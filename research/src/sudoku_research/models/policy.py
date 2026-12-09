"""Masked action policy for the RL experiment: a GNN trunk with action and value heads.

Actions are (cell, digit) pairs, read as 81x9 logits. Illegal actions are
masked outside the network (by the environment in training and by the app in
the browser), never learned away.
"""

from __future__ import annotations

import torch
from torch import nn

from .graph import GNN


class Policy(nn.Module):
    family = "policy"

    def __init__(self, in_features: int, width: int = 48, rounds: int = 4):
        super().__init__()
        self.trunk = GNN(in_features, width, rounds)
        self.value = nn.Sequential(nn.Linear(width, width), nn.ReLU(), nn.Linear(width, 1))

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        h = self.trunk.hidden_states(x)[-1]
        return {"action_logits": self.trunk.dec(h), "value": self.value(h.mean(dim=1))}
