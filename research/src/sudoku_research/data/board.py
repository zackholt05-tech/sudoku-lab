"""Board geometry shared by features, models and the RL environment.

Cells are 0..80 row-major; digits 1..9, 0 = empty (the app's canonical
81-character encoding). Peers share a row, column or box: 20 per cell.
"""

from __future__ import annotations

import torch

CELLS = 81
DIGITS = 9
NEIGHBORS = 20


def _peers(i: int) -> list[int]:
    r, c = divmod(i, 9)
    b = (r // 3) * 3 + c // 3
    out = []
    for j in range(CELLS):
        if j == i:
            continue
        rj, cj = divmod(j, 9)
        if rj == r or cj == c or (rj // 3) * 3 + cj // 3 == b:
            out.append(j)
    return out


def neighbor_table() -> torch.Tensor:
    """[81, 20] int64: each cell's peers in ascending order."""
    return torch.tensor([_peers(i) for i in range(CELLS)], dtype=torch.int64)


def relation_table() -> torch.Tensor:
    """[81, 20, 3] float32 multi-hot (same row, same column, same box) per peer edge."""
    nb = neighbor_table()
    rel = torch.zeros(CELLS, NEIGHBORS, 3)
    for i in range(CELLS):
        r, c = divmod(i, 9)
        for k, j in enumerate(nb[i].tolist()):
            rj, cj = divmod(j, 9)
            rel[i, k, 0] = float(rj == r)
            rel[i, k, 1] = float(cj == c)
            rel[i, k, 2] = float((rj // 3, cj // 3) == (r // 3, c // 3))
    return rel


def peer_matrix() -> torch.Tensor:
    """[81, 81] float32 adjacency: 1 where two distinct cells are peers."""
    a = torch.zeros(CELLS, CELLS)
    nb = neighbor_table()
    a[torch.arange(CELLS).unsqueeze(1), nb] = 1.0
    return a


def unit_index() -> torch.Tensor:
    """[27, 9] int64: the cells of each row, column and box."""
    rows = [[r * 9 + c for c in range(9)] for r in range(9)]
    cols = [[r * 9 + c for r in range(9)] for c in range(9)]
    boxes = [[(br * 3 + r) * 9 + bc * 3 + c for r in range(3) for c in range(3)] for br in range(3) for bc in range(3)]
    return torch.tensor(rows + cols + boxes, dtype=torch.int64)


def parse_board(s: str) -> list[int]:
    if len(s) != CELLS or any(ch not in "0123456789" for ch in s):
        raise ValueError("A board is 81 characters, each 0-9.")
    return [int(ch) for ch in s]


def encode_board(cells: list[int] | torch.Tensor) -> str:
    return "".join(str(int(v)) for v in cells)


def conflicts(boards: torch.Tensor) -> torch.Tensor:
    """[B] int64: number of duplicated (unit, digit) pairs among filled cells."""
    units = unit_index().to(boards.device)
    vals = boards[:, units]  # [B, 27, 9]
    onehot = torch.nn.functional.one_hot(vals, DIGITS + 1)[..., 1:]  # [B, 27, 9, 9]
    counts = onehot.sum(dim=2)  # [B, 27, 9]
    return (counts - 1).clamp(min=0).sum(dim=(1, 2))


def is_valid_solution(boards: torch.Tensor, givens: torch.Tensor) -> torch.Tensor:
    """[B] bool: complete, conflict-free, and agrees with every given."""
    complete = (boards > 0).all(dim=1)
    keeps = ((givens == 0) | (boards == givens)).all(dim=1)
    return complete & keeps & (conflicts(boards) == 0)
