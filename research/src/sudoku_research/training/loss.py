"""Training objective: cross-entropy on unresolved cells only.

Given cells are trivially copyable, so they carry no loss. With deep
supervision, every exported round is trained and the loss is the mean over
rounds; otherwise only the final logits are trained. Constraint penalties
are not part of the launch objective.
"""

from __future__ import annotations

import torch
import torch.nn.functional as F


def empty_cell_ce(logits: torch.Tensor, solution: torch.Tensor, empty: torch.Tensor) -> torch.Tensor:
    """Mean CE over empty cells. logits [B, 81, 9], solution [B, 81] digits 1..9, empty [B, 81] bool."""
    ce = F.cross_entropy(logits.reshape(-1, 9), (solution - 1).reshape(-1), reduction="none").reshape(solution.shape)
    return (ce * empty).sum() / empty.sum().clamp(min=1)


def model_loss(out: dict[str, torch.Tensor], solution: torch.Tensor, empty: torch.Tensor, deep_supervision: bool) -> torch.Tensor:
    rounds = out.get("round_logits")
    if deep_supervision and rounds is not None:
        return torch.stack([empty_cell_ce(rounds[:, r], solution, empty) for r in range(rounds.shape[1])]).mean()
    return empty_cell_ce(out["logits"], solution, empty)
