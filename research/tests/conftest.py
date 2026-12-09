from __future__ import annotations

from pathlib import Path

import pytest

from sudoku_research.data.corpus import load_corpus

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session")
def tiny_corpus():
    return load_corpus(FIXTURES / "tiny" / "tiny.json", FIXTURES / "tiny")
