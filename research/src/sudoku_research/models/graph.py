"""Constraint-graph models: GNN (per-round weights) and RRN (shared weights).

The graph has one node per cell and a directed edge from each of a cell's 20
peers, carrying a multi-hot relation (same row, same column, same box), so
overlapping memberships are preserved. Round t computes, for every edge,

    m_ij = W_o relu(W_i h_i + W_j h_j + W_r rel_ij)

(an MLP over the concatenation [h_i, h_j, rel_ij], with the first layer split
by input), and aggregates by the mean over the 20 peers. Each round's hidden
state is decoded to 9 digit logits by a shared decoder and supervised (deep
supervision), so the exported per-round logits are real model outputs.

Neighbor gathering uses a fixed index table (Gather), not scatter, so the
export stays within operators the browser runtime supports.
"""

from __future__ import annotations

import torch
from torch import nn

from ..data.board import neighbor_table, relation_table


class EdgeMessage(nn.Module):
    def __init__(self, width: int):
        super().__init__()
        self.wi = nn.Linear(width, width)
        self.wj = nn.Linear(width, width, bias=False)
        self.wr = nn.Linear(3, width, bias=False)
        self.out = nn.Linear(width, width)

    def forward(self, h: torch.Tensor, nb: torch.Tensor, rel: torch.Tensor) -> torch.Tensor:
        b, n, w = h.shape
        hj = torch.index_select(self.wj(h), 1, nb.reshape(-1)).reshape(b, n, nb.shape[1], w)
        e = torch.relu(self.wi(h).unsqueeze(2) + hj + self.wr(rel).unsqueeze(0))
        return self.out(e).mean(dim=2)


class _GraphBase(nn.Module):
    def __init__(self, in_features: int, width: int):
        super().__init__()
        self.register_buffer("nb", neighbor_table(), persistent=False)
        self.register_buffer("rel", relation_table(), persistent=False)
        self.enc = nn.Sequential(nn.Linear(in_features, width), nn.ReLU(), nn.Linear(width, width))
        self.dec = nn.Linear(width, 9)


class GNN(_GraphBase):
    family = "gnn"

    def __init__(self, in_features: int, width: int = 64, rounds: int = 4):
        super().__init__(in_features, width)
        self.msg = nn.ModuleList(EdgeMessage(width) for _ in range(rounds))
        self.upd = nn.ModuleList(
            nn.Sequential(nn.Linear(2 * width + in_features, width), nn.ReLU(), nn.Linear(width, width)) for _ in range(rounds)
        )
        self.norm = nn.ModuleList(nn.LayerNorm(width) for _ in range(rounds))

    def hidden_states(self, x: torch.Tensor) -> list[torch.Tensor]:
        h = self.enc(x)
        states = []
        for msg, upd, norm in zip(self.msg, self.upd, self.norm):
            m = msg(h, self.nb, self.rel)
            h = norm(h + upd(torch.cat([h, m, x], dim=-1)))
            states.append(h)
        return states

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        rounds = torch.stack([self.dec(h) for h in self.hidden_states(x)], dim=1)
        return {"logits": rounds[:, -1], "round_logits": rounds}


class RRN(_GraphBase):
    """Recurrent relational network: one message function and one GRU update, applied every round."""

    family = "rrn"

    def __init__(self, in_features: int, width: int = 64, rounds: int = 8):
        super().__init__(in_features, width)
        self.rounds = rounds
        self.msg = EdgeMessage(width)
        self.inp = nn.Sequential(nn.Linear(2 * width, width), nn.ReLU(), nn.Linear(width, width))
        self.gru = nn.GRUCell(width, width)

    def forward(self, x: torch.Tensor) -> dict[str, torch.Tensor]:
        b = x.shape[0]
        xe = self.enc(x)
        h = xe
        outs = []
        for _ in range(self.rounds):
            m = self.msg(h, self.nb, self.rel)
            u = self.inp(torch.cat([xe, m], dim=-1))
            h = self.gru(u.reshape(b * 81, -1), h.reshape(b * 81, -1)).reshape(b, 81, -1)
            outs.append(self.dec(h))
        rounds = torch.stack(outs, dim=1)
        return {"logits": rounds[:, -1], "round_logits": rounds}
