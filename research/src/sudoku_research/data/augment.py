"""Label-preserving training augmentation.

Every transform here maps valid Sudoku solutions to valid solutions, so the
target moves with the input: digit relabeling, band and stack permutations,
row permutations within a band, column permutations within a stack, and
transposition. ``reveal`` copies extra solution digits into the input to make
partially filled states; these are partially revealed solutions, not human
solving trajectories. Augmentation applies to the training split only.
"""

from __future__ import annotations

import torch

from .board import CELLS


def _block_perm(batch: int, gen: torch.Generator, device: torch.device) -> torch.Tensor:
    """[B, 9]: a random permutation of 3 blocks of 3, each permuted internally."""
    blocks = torch.argsort(torch.rand(batch, 3, generator=gen), dim=1)
    inner = torch.argsort(torch.rand(batch, 3, 3, generator=gen), dim=2)
    perm = blocks.unsqueeze(-1) * 3 + torch.gather(inner, 1, blocks.unsqueeze(-1).expand(-1, -1, 3))
    return perm.reshape(batch, 9).to(device)


def random_symmetry(batch: int, gen: torch.Generator, device: torch.device) -> tuple[torch.Tensor, torch.Tensor]:
    """A per-sample cell gather index [B, 81] and digit relabel table [B, 10]."""
    rows = _block_perm(batch, gen, device)
    cols = _block_perm(batch, gen, device)
    transpose = (torch.rand(batch, generator=gen) < 0.5).to(device)
    src_r = rows.unsqueeze(2).expand(-1, -1, 9)
    src_c = cols.unsqueeze(1).expand(-1, 9, -1)
    straight = src_r * 9 + src_c
    flipped = src_c * 9 + src_r
    index = torch.where(transpose.view(-1, 1, 1), flipped, straight).reshape(batch, CELLS)
    relabel = torch.zeros(batch, 10, dtype=torch.int64)
    relabel[:, 1:] = torch.argsort(torch.rand(batch, 9, generator=gen), dim=1) + 1
    return index, relabel.to(device)


def apply_symmetry(boards: torch.Tensor, index: torch.Tensor, relabel: torch.Tensor) -> torch.Tensor:
    moved = torch.gather(boards, 1, index)
    return torch.gather(relabel, 1, moved)


def reveal(givens: torch.Tensor, solution: torch.Tensor, prob: float, max_extra: int, gen: torch.Generator) -> torch.Tensor:
    """With probability ``prob`` per sample, fill 1..max_extra random empty cells from the solution."""
    if prob <= 0 or max_extra <= 0:
        return givens
    batch = givens.shape[0]
    device = givens.device
    empty = givens == 0
    k = torch.randint(1, max_extra + 1, (batch,), generator=gen).to(device)
    k = torch.minimum(k, (empty.sum(dim=1) - 1).clamp(min=0))
    k = torch.where((torch.rand(batch, generator=gen) < prob).to(device), k, torch.zeros_like(k))
    score = torch.rand(batch, CELLS, generator=gen).to(device)
    score = torch.where(empty, score, torch.full_like(score, 2.0))
    rank = torch.argsort(torch.argsort(score, dim=1), dim=1)
    chosen = rank < k.unsqueeze(1)
    return torch.where(chosen, solution, givens)
