import pytest
import torch

from sudoku_research.data.features import FEATURE_WIDTH, encode
from sudoku_research.models.registry import OUTPUTS, build_model, parameter_count

ARCHS = [
    {"family": "mlp", "features": "cells-onehot-cand-v1", "hidden": 32, "layers": 2},
    {"family": "cnn", "features": "cells-onehot-cand-v1", "channels": 8, "layers": 2},
    {"family": "gnn", "features": "cells-onehot-cand-v1", "width": 16, "rounds": 3},
    {"family": "gnn", "features": "cells-onehot-v1", "width": 16, "rounds": 2},
    {"family": "rrn", "features": "cells-onehot-cand-v1", "width": 16, "rounds": 4},
    {"family": "transformer", "features": "cells-onehot-cand-v1", "width": 16, "layers": 2, "heads": 2, "ff": 32},
    {"family": "policy", "features": "cells-onehot-cand-v1", "width": 16, "rounds": 2},
]


@pytest.mark.parametrize("arch", ARCHS, ids=lambda a: f"{a['family']}-{a['features']}")
def test_output_shapes(arch, tiny_corpus):
    torch.manual_seed(0)
    model = build_model(arch).eval()
    x = encode(tiny_corpus.splits["train"].givens[:3], arch["features"])
    assert x.shape[-1] == FEATURE_WIDTH[arch["features"]]
    out = model(x)
    assert [k for k, _ in OUTPUTS[arch["family"]]] == list(out)
    first = out[OUTPUTS[arch["family"]][0][0]]
    assert first.shape == (3, 81, 9)
    if "round_logits" in out:
        assert out["round_logits"].shape == (3, arch["rounds"], 81, 9)
        assert torch.allclose(out["round_logits"][:, -1], out["logits"])
    if "attention" in out:
        a = out["attention"]
        assert a.shape == (3, arch["layers"], arch["heads"], 81, 81)
        assert torch.allclose(a.sum(-1), torch.ones(()), atol=1e-5)
    if "value" in out:
        assert out["value"].shape == (3, 1)
    assert parameter_count(model) > 0


def test_graph_models_are_equivariant_to_band_permutation(tiny_corpus):
    torch.manual_seed(0)
    model = build_model({"family": "gnn", "features": "cells-onehot-cand-v1", "width": 16, "rounds": 2}).eval()
    g = tiny_corpus.splits["train"].givens[:2]
    perm = torch.tensor([r * 9 + c for r in [3, 4, 5, 0, 1, 2, 6, 7, 8] for c in range(9)])
    with torch.no_grad():
        a = model(encode(g, "cells-onehot-cand-v1"))["logits"]
        b = model(encode(g[:, perm], "cells-onehot-cand-v1"))["logits"]
    assert torch.allclose(a[:, perm], b, atol=1e-5)
