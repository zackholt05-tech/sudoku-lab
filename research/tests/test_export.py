import json

import onnx
import pytest
import torch

from sudoku_research.export.onnx_export import OPSET, check_parity, export_model, file_digest, output_names, parity_boards
from sudoku_research.models.registry import build_model

ARCHS = [
    {"family": "mlp", "features": "cells-onehot-cand-v1", "hidden": 16, "layers": 2},
    {"family": "cnn", "features": "cells-onehot-cand-v1", "channels": 8, "layers": 2},
    {"family": "gnn", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 2},
    {"family": "rrn", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 3},
    {"family": "transformer", "features": "cells-onehot-cand-v1", "width": 8, "layers": 1, "heads": 2, "ff": 16},
    {"family": "policy", "features": "cells-onehot-cand-v1", "width": 8, "rounds": 2},
]


@pytest.mark.parametrize("arch", ARCHS, ids=lambda a: a["family"])
def test_export_parity(arch, tmp_path, tiny_corpus):
    torch.manual_seed(0)
    model = build_model(arch).eval()
    path = tmp_path / f"{arch['family']}.onnx"
    export_model(model, arch["family"], arch["features"], path)
    m = onnx.load(str(path))
    assert [o.name for o in m.graph.output] == output_names(arch["family"])
    assert [i.name for i in m.graph.input] == ["cells"]
    assert any(o.version == OPSET for o in m.opset_import)
    assert not (tmp_path / f"{arch['family']}.onnx.data").exists()
    # No exporter debug metadata (it carries local file paths).
    raw = path.read_bytes()
    assert b"stack_trace" not in raw and b"File \"" not in raw and str(tmp_path).encode() not in raw
    assert all(len(n.metadata_props) == 0 for n in m.graph.node)
    t = tiny_corpus.splits["test"]
    pairs = [("".join(map(str, t.givens[0].tolist())), "".join(map(str, t.solution[0].tolist())))]
    report = check_parity(model, arch["family"], arch["features"], path, parity_boards(pairs))
    assert report["passed"], report["maxAbsDiff"]
    assert len(report["fixture"]["values"][0]) == 729
    json.dumps(report)
    sha, size = file_digest(path)
    assert len(sha) == 64 and size == path.stat().st_size
