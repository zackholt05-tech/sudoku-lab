"""Compact transformer over 81 cell tokens with learned positional embeddings.

Attention is computed explicitly so the per-layer, per-head weights can be
exported as a model output. Attention weights show where a layer reads from;
they are not an explanation of the prediction.
"""

from __future__ import annotations

import math

import torch
from torch import nn


class Block(nn.Module):
    def __init__(self, width: int, heads: int, ff: int, dropout: float):
        super().__init__()
        self.heads = heads
        self.ln1 = nn.LayerNorm(width)
        self.qkv = nn.Linear(width, 3 * width)
        self.proj = nn.Linear(width, width)
        self.ln2 = nn.LayerNorm(width)
        self.ff = nn.Sequential(nn.Linear(width, ff), nn.GELU(), nn.Linear(ff, width))
        self.drop = nn.Dropout(dropout)

    def forward(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        b, n, w = x.shape
        dh = w // self.heads
        q, k, v = self.qkv(self.ln1(x)).reshape(b, n, 3, self.heads, dh).permute(2, 0, 3, 1, 4)
        att = torch.softmax(torch.matmul(q, k.transpose(-1, -2)) / math.sqrt(dh), dim=-1)
        y = torch.matmul(att, v).transpose(1, 2).reshape(b, n, w)
        x = x + self.drop(self.proj(y))
        x = x + self.drop(self.ff(self.ln2(x)))
        return x, att


class Transformer(nn.Module):
    family = "transformer"

    def __init__(self, in_features: int, width: int = 96, layers: int = 3, heads: int = 4, ff: int = 384, dropout: float = 0.1):
        super().__init__()
        if width % heads:
            raise ValueError("width must be divisible by heads")
        self.inp = nn.Linear(in_features, width)
        self.pos = nn.Parameter(torch.randn(81, width) * 0.02)
        self.blocks = nn.ModuleList(Block(width, heads, ff, dropout) for _ in range(layers))
        self.ln = nn.LayerNorm(width)
        self.head = nn.Linear(width, 9)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        h = self.inp(x) + self.pos
        maps = []
        for blk in self.blocks:
            h, att = blk(h)
            maps.append(att)
        return {"logits": self.head(self.ln(h)), "attention": torch.stack(maps, dim=1)}
