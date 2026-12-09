import json
import shutil

import pytest

from conftest import FIXTURES
from sudoku_research.data.corpus import CorpusError, load_corpus, puzzle_id


def test_loads_and_verifies(tiny_corpus):
    m = tiny_corpus.manifest
    assert sum(len(s) for s in tiny_corpus.splits.values()) == m["records"]
    for name, s in tiny_corpus.splits.items():
        assert len(s) == m["stats"]["bySplit"][name]
    assert all(lbl == "requires-search" for lbl in tiny_corpus.splits["ood-search"].labels)
    assert "requires-search" not in tiny_corpus.splits["train"].labels


def test_python_puzzle_ids_match_typescript(tiny_corpus):
    line = (FIXTURES / "tiny" / "corpus.jsonl").read_text().splitlines()[0]
    r = json.loads(line)
    assert puzzle_id(r["givens"]) == r["id"]


def test_no_group_crosses_splits(tiny_corpus):
    seen = {}
    for name, s in tiny_corpus.splits.items():
        for g in s.groups:
            assert seen.setdefault(g, name) == name


def test_rejects_tampered_corpus(tmp_path):
    shutil.copy(FIXTURES / "tiny" / "tiny.json", tmp_path / "tiny.json")
    lines = (FIXTURES / "tiny" / "corpus.jsonl").read_text().splitlines()
    r = json.loads(lines[0])
    r["split"] = "test" if r["split"] != "test" else "train"
    (tmp_path / "corpus.jsonl").write_text("\n".join([json.dumps(r)] + lines[1:]) + "\n")
    with pytest.raises(CorpusError):
        load_corpus(tmp_path / "tiny.json", tmp_path)
