"""Grid baselines without explicit constraint structure: MLP and CNN.

The MLP sees the flattened board and has no notion of rows, columns or boxes
beyond what it learns. The CNN's 3x3 kernels are local: L layers give a
receptive field of (2L+1)x(2L+1) cells, so 4 layers just span the 9x9 grid,
but the row/column/box constraints are never built in.
"""

from __future__ import annotations

import torch
from torch import nn


class MLP(nn.Module):
    family = "mlp"

    def __init__(self, in_features: int, hidden: int = 256, layers: int = 3, dropout: float = 0.1):
        super().__init__()
        dims = [81 * in_features] + [hidden] * layers
        body: list[nn.Module] = []
        for a, b in zip(dims, dims[1:]):
            body += [nn.Linear(a, b), nn.LayerNorm(b), nn.GELU(), nn.Dropout(dropout)]
        self.body = nn.Sequential(*body)
        self.head = nn.Linear(hidden, 81 * 9)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        b = x.shape[0]
        return {"logits": self.head(self.body(x.reshape(b, -1))).reshape(b, 81, 9)}


class CNN(nn.Module):
    family = "cnn"

    def __init__(self, in_features: int, channels: int = 64, layers: int = 4):
        super().__init__()
        convs: list[nn.Module] = []
        c_in = in_features
        for _ in range(layers):
            convs += [nn.Conv2d(c_in, channels, 3, padding=1), nn.BatchNorm2d(channels), nn.ReLU()]
            c_in = channels
        self.body = nn.Sequential(*convs)
        self.head = nn.Conv2d(channels, 9, 1)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        b = x.shape[0]
        g = x.reshape(b, 9, 9, -1).permute(0, 3, 1, 2)
        out = self.head(self.body(g))  # [B, 9, 9, 9] as [B, digit, row, col]
        return {"logits": out.permute(0, 2, 3, 1).reshape(b, 81, 9)}
