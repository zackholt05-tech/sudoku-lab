"""Batched Sudoku placement environment for the RL experiment.

- State: the current board and its legal-action mask, computed from the
  board alone.
- Action: index a in [0, 729) places digit (a % 9) + 1 in cell a // 9. Only
  legal actions (empty cell, digit not held by a peer) may be taken; the
  policy's logits are masked before sampling.
- Transition: the placement is applied.
- Terminal: the board is complete (success, reward +1), or some empty cell
  has no candidate left (dead end, reward -1). Episodes cannot exceed the
  number of empty cells. Every other step has reward 0.

The reward never reads the stored solution: a complete board reached by
legal placements is necessarily valid, and for a unique puzzle it is the
solution. No solution digits are used in training or at inference.
"""

from __future__ import annotations

import torch

from ..data.features import candidates, dead_cells, encode

FEATURES = "cells-onehot-cand-v1"


class PlacementEnv:
    def __init__(self, givens: torch.Tensor):
        self.givens = givens.clone()
        self.board = givens.clone()
        b = givens.shape[0]
        self.done = torch.zeros(b, dtype=torch.bool, device=givens.device)
        self.success = torch.zeros_like(self.done)
        self.dead = torch.zeros_like(self.done)
        self.steps = torch.zeros(b, dtype=torch.int64, device=givens.device)
        self._finish()

    def legal(self) -> torch.Tensor:
        """[B, 729] bool. All-false for finished episodes."""
        mask = candidates(self.board) & (self.board == 0).unsqueeze(-1)
        return mask.reshape(-1, 729) & ~self.done.unsqueeze(1)

    def features(self) -> torch.Tensor:
        return encode(self.board, FEATURES)

    def _finish(self) -> torch.Tensor:
        complete = (self.board > 0).all(dim=1)
        dead = dead_cells(self.board).any(dim=1) & ~complete
        newly = ~self.done & (complete | dead)
        self.success |= newly & complete
        self.dead |= newly & dead
        self.done |= newly
        return newly

    def step(self, actions: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Apply one action per unfinished episode. Returns (reward, newly finished)."""
        live = ~self.done
        legal = self.legal()
        rows = torch.arange(actions.shape[0], device=actions.device)
        if bool((live & ~legal[rows, actions]).any()):
            raise ValueError("An illegal action was taken.")
        cell, digit = actions // 9, actions % 9 + 1
        self.board[rows[live], cell[live]] = digit[live]
        self.steps += live.long()
        newly = self._finish()
        reward = torch.zeros(actions.shape[0], device=actions.device)
        reward[newly & self.success] = 1.0
        reward[newly & self.dead] = -1.0
        return reward, newly
