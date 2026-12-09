"""Input features. Must match src/ml/features.ts exactly (see the golden fixture tests).

Schemas (per cell, concatenated in this order):
- ``cells-onehot-v1`` (10): one-hot of the cell value, index 0 = empty.
- ``cells-onehot-cand-v1`` (19): the one-hot, then a 9-bit candidate mask
  computed from the input state alone. For an empty cell, digit d is a
  candidate if no peer holds d. For a filled cell the mask is the one-hot of
  its own digit. No solution information is used.
"""

from __future__ import annotations

import torch
import torch.nn.functional as F

from .board import DIGITS, peer_matrix

FEATURE_WIDTH = {"cells-onehot-v1": 10, "cells-onehot-cand-v1": 19}

_PEERS: dict[torch.device, torch.Tensor] = {}


def _peers(device: torch.device) -> torch.Tensor:
    if device not in _PEERS:
        _PEERS[device] = peer_matrix().to(device)
    return _PEERS[device]


def candidates(boards: torch.Tensor) -> torch.Tensor:
    """[B, 81, 9] bool legal-candidate mask from the state alone (see module doc)."""
    onehot = F.one_hot(boards, DIGITS + 1)[..., 1:].float()  # [B, 81, 9]
    used = torch.matmul(_peers(boards.device), onehot) > 0
    empty = (boards == 0).unsqueeze(-1)
    return torch.where(empty, ~used, onehot > 0)


def dead_cells(boards: torch.Tensor) -> torch.Tensor:
    """[B, 81] bool: empty cells with no candidate (a contradiction)."""
    return (boards == 0) & ~candidates(boards).any(dim=-1)


def encode(boards: torch.Tensor, schema: str) -> torch.Tensor:
    """[B, 81] int64 boards -> [B, 81, F] float32 features."""
    if schema not in FEATURE_WIDTH:
        raise ValueError(f"Unknown feature schema: {schema}")
    onehot = F.one_hot(boards, DIGITS + 1).float()
    if schema == "cells-onehot-v1":
        return onehot
    return torch.cat([onehot, candidates(boards).float()], dim=-1)
