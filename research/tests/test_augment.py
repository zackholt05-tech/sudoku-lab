import torch

from sudoku_research.data.augment import apply_symmetry, random_symmetry, reveal
from sudoku_research.data.board import is_valid_solution


def test_symmetries_preserve_validity_and_pairing(tiny_corpus):
    t = tiny_corpus.splits["train"]
    gen = torch.Generator().manual_seed(0)
    index, relabel = random_symmetry(len(t), gen, torch.device("cpu"))
    assert bool((torch.sort(index, dim=1).values == torch.arange(81)).all())
    g, s = apply_symmetry(t.givens, index, relabel), apply_symmetry(t.solution, index, relabel)
    assert bool(is_valid_solution(s, g).all())
    assert torch.equal((g > 0).sum(1), (t.givens > 0).sum(1))


def test_reveal_only_copies_solution_digits(tiny_corpus):
    t = tiny_corpus.splits["train"]
    gen = torch.Generator().manual_seed(1)
    g = reveal(t.givens, t.solution, 1.0, 10, gen)
    added = (g > 0) & (t.givens == 0)
    assert bool(added.any())
    assert torch.equal(g[added], t.solution[added])
    assert bool(((t.givens > 0) <= (g > 0)).all())
    assert bool((added.sum(1) <= 10).all()) and bool(((g == 0).sum(1) >= 1).all())
    assert torch.equal(reveal(t.givens, t.solution, 0.0, 10, gen), t.givens)
