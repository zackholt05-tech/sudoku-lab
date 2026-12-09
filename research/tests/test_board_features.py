import json

import torch

from conftest import FIXTURES
from sudoku_research.data.board import conflicts, is_valid_solution, neighbor_table, parse_board, peer_matrix, relation_table, unit_index
from sudoku_research.data.features import FEATURE_WIDTH, candidates, dead_cells, encode


def test_graph_structure():
    nb = neighbor_table()
    assert nb.shape == (81, 20)
    assert all(len(set(r.tolist())) == 20 and i not in r.tolist() for i, r in enumerate(nb))
    a = peer_matrix()
    assert torch.equal(a, a.T) and int(a.sum()) == 81 * 20
    rel = relation_table()
    # Every edge has at least one relation; row and column never both hold.
    assert bool((rel.sum(-1) >= 1).all()) and not bool((rel[..., 0] * rel[..., 1]).any())
    # Each cell has 8 row peers, 8 column peers and 8 box peers (4 of them also row/column).
    assert rel.sum(1)[:, 0].eq(8).all() and rel.sum(1)[:, 1].eq(8).all() and rel.sum(1)[:, 2].eq(8).all()
    assert sorted(unit_index().reshape(-1).bincount().tolist()) == [3] * 81


def test_features_match_typescript_golden_fixture():
    golden = json.loads((FIXTURES / "features-golden.json").read_text())
    boards = torch.tensor([parse_board(b) for b in golden["boards"]])
    for schema, expected in golden["encodings"].items():
        x = encode(boards, schema)
        assert x.shape == (len(boards), 81, FEATURE_WIDTH[schema])
        for k, ones in enumerate(expected):
            assert x[k].reshape(-1).nonzero().squeeze(1).tolist() == ones, (schema, k)


def test_candidates_dead_cells_and_conflicts():
    golden = json.loads((FIXTURES / "features-golden.json").read_text())
    boards = torch.tensor([parse_board(b) for b in golden["boards"]])
    cand = candidates(boards)
    filled = boards > 0
    # Filled cells carry exactly their own digit.
    assert bool((cand.sum(-1)[filled] == 1).all())
    dead = dead_cells(boards)
    assert dead[3, 8] and not bool(dead[:3].any())
    assert conflicts(boards)[2] > 0 and conflicts(boards)[0] == 0


def test_valid_solution_check(tiny_corpus):
    t = tiny_corpus.splits["train"]
    assert bool(is_valid_solution(t.solution, t.givens).all())
    broken = t.solution.clone()
    broken[:, [0, 1]] = broken[:, [1, 0]]
    assert not bool(is_valid_solution(broken, t.givens).any())
