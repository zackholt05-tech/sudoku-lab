"""Export a trained model to ONNX for the browser and check it against PyTorch.

Exports use the torch.export-based exporter (opset 18) with weights embedded
in a single file, a fixed batch size of 1, one input ``cells`` [1, 81, F] and
the family's outputs in the order given by ``models.registry.OUTPUTS``.
Parity is checked with ONNX Runtime (CPU) on fixed boards; the same boards
and reference logits become the fixture for the TypeScript parity test, which
also checks that the browser's feature encoding matches Python's.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import torch
from torch import nn

from ..data.board import encode_board, parse_board
from ..data.features import encode
from ..models.registry import OUTPUTS

OPSET = 18
TOLERANCE = 1e-4
# The exporter's optimizer constant-folds the graph models' per-edge relation
# embedding (a fixed [81, 20, 3] table through a linear layer) into an
# [81, 20, width] tensor per round, tripling the file. ONNX Runtime folds it
# in memory at load time anyway, so these families skip the optimizer.
UNFOLDED = {"gnn", "rrn", "policy"}


class _Ordered(nn.Module):
    def __init__(self, model: nn.Module, names: list[str]):
        super().__init__()
        self.model = model
        self.names = names

    def forward(self, cells: torch.Tensor):
        out = self.model(cells)
        return tuple(out[n] for n in self.names)


def output_names(family: str) -> list[str]:
    return [n for n, _ in OUTPUTS[family]]


def export_model(model: nn.Module, family: str, features: str, path: Path) -> None:
    model.eval()
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    x = encode(torch.zeros(1, 81, dtype=torch.int64), features)
    names = output_names(family)
    torch.onnx.export(
        _Ordered(model, names).eval(),
        (x,),
        str(path),
        input_names=["cells"],
        output_names=names,
        opset_version=OPSET,
        dynamo=True,
        external_data=False,
        optimize=family not in UNFOLDED,
    )
    strip_metadata(path)


def strip_metadata(path: Path) -> None:
    """Remove exporter debug metadata (stack traces with local file paths, FX node dumps, name scopes)
    from every node, value and graph, leaving only the computation and weights."""
    import onnx

    m = onnx.load(str(path))

    def clean_graph(g) -> None:
        g.doc_string = ""
        del g.metadata_props[:]
        for v in list(g.input) + list(g.output) + list(g.value_info) + list(g.initializer):
            v.doc_string = ""
            del v.metadata_props[:]
        for n in g.node:
            n.doc_string = ""
            del n.metadata_props[:]
            for attr in n.attribute:
                if attr.g is not None and attr.HasField("g"):
                    clean_graph(attr.g)
                for sub in attr.graphs:
                    clean_graph(sub)

    clean_graph(m.graph)
    for f in m.functions:
        f.doc_string = ""
        del f.metadata_props[:]
        for n in f.node:
            n.doc_string = ""
            del n.metadata_props[:]
    m.doc_string = ""
    del m.metadata_props[:]
    onnx.save(m, str(path))


def parity_boards(puzzles: list[tuple[str, str]]) -> list[str]:
    """Fixed parity inputs: each puzzle, the same puzzle with half its empty cells filled from the solution, and the empty board."""
    boards = []
    for givens, solution in puzzles:
        boards.append(givens)
        g = parse_board(givens)
        s = parse_board(solution)
        empties = [i for i, v in enumerate(g) if v == 0]
        for i in empties[::2]:
            g[i] = s[i]
        boards.append(encode_board(g))
    boards.append("0" * 81)
    return boards


def check_parity(model: nn.Module, family: str, features: str, path: Path, boards: list[str]) -> dict:
    import onnxruntime as ort

    model.eval()
    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    names = output_names(family)
    worst = {n: 0.0 for n in names}
    reference, others = [], []
    with torch.no_grad():
        for b in boards:
            x = encode(torch.tensor([parse_board(b)], dtype=torch.int64), features)
            ref = model(x)
            got = sess.run(names, {"cells": x.numpy()})
            for n, g in zip(names, got):
                worst[n] = max(worst[n], float((torch.from_numpy(g) - ref[n]).abs().max()))
            reference.append([round(v, 6) for v in ref[names[0]].reshape(-1).tolist()])
            others.append({n: _sample(ref[n]) for n in names[1:]})
    return {
        "tolerance": TOLERANCE,
        "maxAbsDiff": worst,
        "passed": all(v <= TOLERANCE for v in worst.values()),
        "fixture": {"family": family, "features": features, "output": names[0], "boards": boards, "values": reference, "others": others},
    }


def _sample(t: torch.Tensor, target: int = 512) -> dict:
    """A compact reference for a secondary output: its shape and every ``stride``-th value."""
    flat = t.reshape(-1)
    stride = max(1, flat.numel() // target)
    return {"shape": list(t.shape), "stride": stride, "values": [round(v, 6) for v in flat[::stride].tolist()]}


def file_digest(path: Path) -> tuple[str, int]:
    data = Path(path).read_bytes()
    return hashlib.sha256(data).hexdigest(), len(data)


def write_json(path: Path, obj: object) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n")
