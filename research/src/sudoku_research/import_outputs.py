"""Import notebook training outputs: verify, export to ONNX, check parity, publish.

    python -m sudoku_research.import_outputs path/to/sudoku-lab-training-outputs-launch-1.zip

Steps, stopping at the first failure:
1. The outputs' corpus ID, SHA-256 and split hash must match the local
   manifest, and every run summary must name the same corpus.
2. Each released model (and the RL policy) is rebuilt from its config and
   weights, exported to ONNX, and checked against PyTorch with ONNX Runtime.
3. Writes the ONNX files, ``manifest.json`` (measured SHA-256 and sizes) and
   a compact results file to the public model directory; raw outputs and
   parity fixtures to research/results/<plan>/; model cards to docs/model-cards/.

Then run ``npm run models:verify`` to check the browser runtime against the
same parity fixtures and to evaluate neural-guided search.
"""

from __future__ import annotations

import argparse
import gzip
import json
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

import torch

from .data.corpus import Corpus, load_corpus
from .export.onnx_export import check_parity, export_model, file_digest, parity_boards, write_json
from .export.results import TITLES, model_card, model_results, policy_results
from .models.registry import OUTPUTS, build_model, parameter_count
from .paths import ROOT
from .provenance import forward_sha256, source_sha256
from .training.config import config_hash

REPO = ROOT.parent
LICENSE = "Apache-2.0 (weights trained by this project on its own generated corpus)"


class ImportError_(RuntimeError):
    pass


def _shape(family: str, name: str, arch: dict) -> list[int]:
    if name in ("logits", "action_logits"):
        return [1, 81, 9]
    if name == "round_logits":
        return [1, arch["rounds"], 81, 9]
    if name == "attention":
        return [1, arch["layers"], arch["heads"], 81, 81]
    if name == "value":
        return [1, 1]
    raise ValueError(name)


def _load(src: Path, tmp: Path) -> Path:
    if src.is_dir():
        return src
    with zipfile.ZipFile(src) as z:
        z.extractall(tmp)
    return tmp


def import_outputs(src: Path, public_dir: Path, results_dir: Path, cards_dir: Path | None, artifact_base: str, status: str | None, corpus: Corpus | None = None, log=print) -> dict:
    with tempfile.TemporaryDirectory() as t:
        root = _load(Path(src), Path(t))
        bundle = json.loads((root / "bundle.json").read_text())
        plan = bundle["plan"]
        if corpus is None:
            from .run_plan import plan_corpus

            corpus = plan_corpus(plan)
        source = bundle["source"]
        local_forward = forward_sha256()
        if source["forwardSha256"] != local_forward:
            raise ImportError_(
                "The model code (models/, data/board.py, data/features.py) differs from the code these outputs were trained with "
                f"(trained at {source['revision']}). Check out that revision before importing."
            )
        source = {**source, "matchesLocal": source["sourceSha256"] == source_sha256()}
        if not source["matchesLocal"]:
            log("note: package code outside the model definitions differs from the training run; recorded in the results.")
        local = {"id": corpus.id, "sha256": corpus.manifest["sha256"], "splitHash": corpus.manifest["splitHash"]}
        if bundle["corpus"] != local:
            raise ImportError_(f"Outputs were trained on corpus {bundle['corpus']}, but the local corpus is {local}.")
        runs = {}
        for r in bundle["runs"]:
            d = root / "runs" / r["runKey"]
            s = json.loads((d / "summary.json").read_text())
            if s["corpusSha256"] != local["sha256"] or s["splitHash"] != local["splitHash"]:
                raise ImportError_(f"Run {r['runKey']} names a different corpus.")
            if config_hash(s["config"], corpus.id) != r["configHash"]:
                raise ImportError_(f"Run {r['runKey']} config does not match its recorded hash.")
            if s["source"]["forwardSha256"] != local_forward:
                raise ImportError_(f"Run {r['runKey']} was trained with different model code (revision {s['source']['revision']}).")
            runs[r["runKey"]] = {"entry": r, "summary": s, "evaluation": json.loads((d / "evaluation.json").read_text()), "dir": d}

        public_dir.mkdir(parents=True, exist_ok=True)
        results_dir.mkdir(parents=True, exist_ok=True)
        test = corpus.splits["test"]
        pairs = [("".join(map(str, test.givens[i].tolist())), "".join(map(str, test.solution[i].tolist()))) for i in range(min(2, len(test)))]
        boards = parity_boards(pairs)
        entries, results, failures = [], {"models": {}, "policy": {}, "ablations": {}}, []
        for model_id, key in bundle["release"].items():
            run = runs[key]
            s = run["summary"]
            arch = s["config"]["arch"]
            family = arch["family"]
            model = build_model(arch)
            model.load_state_dict(torch.load(run["dir"] / "best.pt", map_location="cpu", weights_only=True))
            model.eval()
            name = f"{model_id}-{s['modelVersion']}.onnx"
            path = public_dir / name
            export_model(model, family, arch["features"], path)
            report = check_parity(model, family, arch["features"], path, boards)
            write_json(results_dir / "parity" / f"{model_id}.json", {**report, "artifact": name})
            log(f"{model_id}: max |diff| {report['maxAbsDiff']} -> {'ok' if report['passed'] else 'FAILED'}")
            if not report["passed"]:
                failures.append(model_id)
                continue
            sha, size = file_digest(path)
            artifact = {"bytes": size, "compressedBytes": len(gzip.compress(path.read_bytes(), 9))}
            entry = {
                "id": model_id,
                "family": family,
                "title": TITLES[family],
                "version": s["modelVersion"],
                "status": status or ("experimental" if family == "policy" else "released"),
                "description": s["config"].get("description", ""),
                "artifact": f"{artifact_base}{name}",
                "sha256": sha,
                "bytes": size,
                "compressedBytes": artifact["compressedBytes"],
                "inputSchema": arch["features"],
                "inputShape": [1, 81, 19 if arch["features"] == "cells-onehot-cand-v1" else 10],
                "outputs": [{"name": n, "schema": sch, "shape": _shape(family, n, arch)} for n, sch in OUTPUTS[family]],
                "parameters": parameter_count(model),
                "architecture": arch,
                "architectureConfig": f"research/{plan.get('modelDir', 'config/models')}/{model_id}.json@{run['entry']['configHash']}",
                "datasetVersion": corpus.id,
                "datasetSha256": local["sha256"],
                "splitHash": local["splitHash"],
                "trainPuzzles": len(corpus.splits["train"]),
                "training": {
                    "plan": plan["id"],
                    "seed": s["seed"],
                    "seedsTrained": sorted(r["entry"]["seed"] for r in runs.values() if r["entry"]["modelId"] == model_id),
                    "selection": s["selection"],
                    "trainSeconds": s["trainSeconds"],
                    "environment": s["environment"],
                },
                "evaluation": f"{artifact_base}results/{plan['id']}.json#{model_id}",
                "license": LICENSE,
                "provenance": {"revision": source["revision"], "sourceSha256": source["sourceSha256"], "trainedAt": bundle["finishedAt"]},
            }
            entries.append(entry)
            if family == "policy":
                results["policy"][model_id] = policy_results(s, run["evaluation"], artifact)
                res = results["policy"][model_id]
            else:
                mine = [r for r in runs.values() if r["entry"]["modelId"] == model_id and r["entry"]["role"] == "main"]
                released = {"runKey": key, "seed": s["seed"], "bestEpoch": s["bestEpoch"], "epochsRun": s["epochsRun"], "trainSeconds": s["trainSeconds"]}
                results["models"][model_id] = model_results(family, released, [r["evaluation"] for r in mine], [r["summary"] for r in mine], artifact)
                res = results["models"][model_id]
            if cards_dir is not None:
                cards_dir.mkdir(parents=True, exist_ok=True)
                (cards_dir / f"{model_id}.md").write_text(model_card(entry, res, {**local, "bySplit": corpus.manifest["stats"]["bySplit"]}, plan["id"]))
        if failures:
            raise ImportError_(f"Parity failed for {failures}; nothing was published.")
        for r in runs.values():
            if r["entry"]["role"] == "ablation":
                from .export.results import compact_cohort

                results["ablations"][r["entry"]["modelId"]] = {
                    "seed": r["entry"]["seed"],
                    "architecture": r["summary"]["config"]["arch"],
                    "parameters": r["summary"]["parameters"],
                    "cohorts": {n: compact_cohort(c) for n, c in r["evaluation"]["cohorts"].items()},
                }
        check = json.loads((root / "check.json").read_text()) if (root / "check.json").exists() else None
        summary = {
            "format": "neural-results-1",
            "plan": plan["id"],
            "corpus": {**local, "stats": corpus.manifest["stats"], "versions": corpus.manifest["versions"]},
            "training": {"environment": bundle["environment"], "finishedAt": bundle["finishedAt"], "package": bundle["package"], "source": source, "check": check, "releaseRule": bundle.get("releaseRule")},
            **results,
            "guided": None,
        }
        write_json(public_dir / "results" / f"{plan['id']}.json", summary)
        manifest = {"schemaVersion": 1, "plan": plan["id"], "models": entries}
        write_json(public_dir / "manifest.json", manifest)
        raw = results_dir / "raw"
        if raw.exists():
            shutil.rmtree(raw)
        for k, r in runs.items():
            (raw / k).mkdir(parents=True)
            for f in ("summary.json", "evaluation.json", "log.jsonl"):
                shutil.copy(r["dir"] / f, raw / k / f)
        shutil.copy(root / "bundle.json", results_dir / "bundle.json")
        if check:
            shutil.copy(root / "check.json", results_dir / "check.json")
        return manifest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("outputs", help="Training outputs zip (or an unpacked directory).")
    ap.add_argument("--public", default=str(REPO / "public" / "models"))
    ap.add_argument("--results", help="Default: research/results/<plan>/")
    ap.add_argument("--cards", default=str(REPO / "docs" / "model-cards"), help="'none' to skip model cards.")
    ap.add_argument("--artifact-base", default="/models/")
    ap.add_argument("--status", help="Override every model's status (e.g. test-fixture).")
    ap.add_argument("--manifest", help="Corpus manifest (default: manifests/<corpus>.json).")
    ap.add_argument("--data", help="Corpus directory (default: data/<corpus>/).")
    a = ap.parse_args()
    corpus = load_corpus(Path(a.manifest), Path(a.data)) if a.manifest and a.data else None
    with zipfile.ZipFile(a.outputs) if Path(a.outputs).is_file() else _nullctx() as z:
        plan_id = json.loads(z.read("bundle.json"))["plan"]["id"] if z else json.loads((Path(a.outputs) / "bundle.json").read_text())["plan"]["id"]
    results = Path(a.results) if a.results else ROOT / "results" / plan_id
    try:
        m = import_outputs(Path(a.outputs), Path(a.public), results, None if a.cards == "none" else Path(a.cards), a.artifact_base, a.status, corpus)
    except ImportError_ as e:
        sys.exit(f"import failed: {e}")
    print(f"published {len(m['models'])} models to {a.public}; raw results in {results}")


class _nullctx:
    def __enter__(self):
        return None

    def __exit__(self, *a):
        return False


if __name__ == "__main__":
    main()
