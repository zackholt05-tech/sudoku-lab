"""Build models from config dicts and describe their output contracts."""

from __future__ import annotations

from torch import nn

from ..data.features import FEATURE_WIDTH
from .graph import GNN, RRN
from .policy import Policy
from .simple import CNN, MLP
from .transformer import Transformer

FAMILIES = {"mlp": MLP, "cnn": CNN, "gnn": GNN, "rrn": RRN, "transformer": Transformer, "policy": Policy}

# Output names in export order, with their schema identifiers.
OUTPUTS = {
    "mlp": [("logits", "81x9-logits-v1")],
    "cnn": [("logits", "81x9-logits-v1")],
    "gnn": [("logits", "81x9-logits-v1"), ("round_logits", "rounds-81x9-logits-v1")],
    "rrn": [("logits", "81x9-logits-v1"), ("round_logits", "rounds-81x9-logits-v1")],
    "transformer": [("logits", "81x9-logits-v1"), ("attention", "layers-heads-81x81-attention-v1")],
    "policy": [("action_logits", "81x9-action-logits-v1"), ("value", "scalar-value-v1")],
}

ARCH_KEYS = {"family", "features"}


def build_model(arch: dict) -> nn.Module:
    family = arch["family"]
    if family not in FAMILIES:
        raise ValueError(f"Unknown model family: {family}")
    kwargs = {k: v for k, v in arch.items() if k not in ARCH_KEYS}
    return FAMILIES[family](in_features=FEATURE_WIDTH[arch["features"]], **kwargs)


def parameter_count(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())
