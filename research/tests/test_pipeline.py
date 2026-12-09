"""End to end: the tiny plan through the notebook runner, then the local import."""

import json
import shutil
import zipfile

import pytest
import torch

from conftest import FIXTURES
from sudoku_research.import_outputs import ImportError_, import_outputs
from sudoku_research.run_plan import check, plan_corpus, run

PLAN = json.loads((FIXTURES / "plan-tiny.json").read_text())
CPU = torch.device("cpu")


@pytest.fixture(scope="module")
def outputs(tmp_path_factory):
    out = tmp_path_factory.mktemp("outputs")
    corpus = plan_corpus(PLAN)
    bundle = run(PLAN, corpus, out, CPU, log=lambda m: None)
    return out, bundle


def test_check_repeats_and_estimates(tmp_path):
    report = check(PLAN, plan_corpus(PLAN), tmp_path, CPU, log=lambda m: None)
    assert report["repeat"]["identical"]
    assert set(report["models"]) == set(PLAN["models"] + PLAN["ablations"]["models"])
    assert report["policy"]["iterations"] == 2 and report["estimate"]["upperBoundHours"] >= 0
    assert (tmp_path / "check.json").exists()


def test_run_writes_resumable_keyed_outputs(outputs):
    out, bundle = outputs
    assert len(bundle["runs"]) == 5 * 2 + 1 + 1
    assert set(bundle["release"]) == set(PLAN["models"]) | {"policy-tiny"}
    assert "forwardSha256" in bundle["source"]
    # A rerun finds every run finished and trains nothing.
    again = run(PLAN, plan_corpus(PLAN), out, CPU, log=lambda m: None)
    assert [r["runKey"] for r in again["runs"]] == [r["runKey"] for r in bundle["runs"]]
    names = zipfile.ZipFile(out / "sudoku-lab-training-outputs-tiny.zip").namelist()
    assert "bundle.json" in names and sum(n.endswith("best.pt") for n in names) == 12


def test_import_exports_and_publishes(outputs, tmp_path):
    out, _ = outputs
    zpath = out / "sudoku-lab-training-outputs-tiny.zip"
    manifest = import_outputs(zpath, tmp_path / "public", tmp_path / "results", tmp_path / "cards", "/models/", "test-fixture", log=lambda m: None)
    ids = {m["id"] for m in manifest["models"]}
    assert ids == set(PLAN["models"]) | {"policy-tiny"}
    for m in manifest["models"]:
        f = tmp_path / "public" / m["artifact"].removeprefix("/models/")
        assert f.stat().st_size == m["bytes"] and m["status"] == "test-fixture" and len(m["sha256"]) == 64
        assert m["provenance"]["sourceSha256"]
    res = json.loads((tmp_path / "public" / "results" / "tiny.json").read_text())
    assert set(res["models"]) == set(PLAN["models"]) and "gnn-tiny-onehot" in res["ablations"]
    assert res["training"]["source"]["matchesLocal"] is True
    assert len(res["models"]["gnn-tiny"]["seeds"]) == 2
    assert (tmp_path / "cards" / "gnn-tiny.md").read_text().startswith("# Model card: gnn-tiny 0.0.1")
    assert all(json.loads(p.read_text())["passed"] for p in (tmp_path / "results" / "parity").glob("*.json"))


def _tampered(out, tmp_path, edit, summary_edit=None):
    d = tmp_path / "tampered"
    with zipfile.ZipFile(out / "sudoku-lab-training-outputs-tiny.zip") as z:
        z.extractall(d)
    b = json.loads((d / "bundle.json").read_text())
    edit(b)
    (d / "bundle.json").write_text(json.dumps(b))
    if summary_edit:
        p = d / "runs" / b["runs"][-1]["runKey"] / "summary.json"
        s = json.loads(p.read_text())
        summary_edit(s)
        p.write_text(json.dumps(s))
    return d


def test_import_refuses_a_run_trained_with_other_model_code(outputs, tmp_path):
    out, _ = outputs
    src = _tampered(out, tmp_path, lambda b: None, lambda s: s["source"].update(forwardSha256="0" * 64))
    with pytest.raises(ImportError_, match="different model code"):
        import_outputs(src, tmp_path / "public", tmp_path / "results", None, "/models/", None, log=lambda m: None)


@pytest.mark.parametrize(
    "edit, message",
    [
        (lambda b: b["source"].update(forwardSha256="0" * 64), "model code"),
        (lambda b: b["corpus"].update(sha256="0" * 64), "corpus"),
        (lambda b: b["runs"][0].update(configHash="0" * 10), "config"),
    ],
    ids=["model-code", "corpus", "config"],
)
def test_import_refuses_mismatches(outputs, tmp_path, edit, message):
    out, _ = outputs
    src = _tampered(out, tmp_path, edit)
    with pytest.raises(ImportError_, match=message):
        import_outputs(src, tmp_path / "public", tmp_path / "results", None, "/models/", None, log=lambda m: None)
    assert not (tmp_path / "public" / "manifest.json").exists()
    shutil.rmtree(src)


def test_time_budget_stops_cleanly_and_rerun_finishes(tmp_path):
    from sudoku_research.run_plan import OutOfTime

    plan = {**PLAN, "models": ["gnn-tiny"], "seeds": [0], "ablations": {}, "policy": None}
    corpus = plan_corpus(plan)
    with pytest.raises(OutOfTime):
        run(plan, corpus, tmp_path, CPU, log=lambda m: None, stop_after_hours=1e-9)
    assert not (tmp_path / "bundle.json").exists()
    bundle = run(plan, corpus, tmp_path, CPU, log=lambda m: None)
    assert len(bundle["runs"]) == 1 and (tmp_path / "bundle.json").exists()
