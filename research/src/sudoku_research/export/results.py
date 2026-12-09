"""Compact public results and model cards from raw run outputs.

Everything here is copied or derived from the evaluation files the notebook
wrote; nothing is estimated or filled in. Missing cohorts stay missing.
"""

from __future__ import annotations

import statistics

TITLES = {"mlp": "MLP", "cnn": "CNN", "gnn": "Graph neural network", "rrn": "Recurrent relational network", "transformer": "Transformer", "policy": "RL placement policy"}


def compact_cohort(c: dict) -> dict:
    o = c["oneShot"]
    out = {
        "puzzles": o["puzzles"],
        "cellAccuracyMasked": o["masked"]["cellAccuracy"],
        "cellAccuracyRaw": o["raw"]["cellAccuracy"],
        "exactMatchMasked": o["masked"]["exactMatch"],
        "exactMatchRaw": o["raw"]["exactMatch"],
        "validSolveMasked": o["masked"]["validSolve"],
        "violationRateRaw": o["raw"]["violationRate"],
        "violationRateMasked": o["masked"]["violationRate"],
        "nllRaw": o["raw"]["nll"],
        "nllMasked": o["masked"]["nll"],
        "eceRaw": o["raw"]["calibration"]["ece"],
        "eceMasked": o["masked"]["calibration"]["ece"],
        "greedySolve": c["greedy"]["solveRate"],
        "greedyDeadEnd": c["greedy"]["deadEndRate"],
        "greedyMeanSteps": c["greedy"]["meanSteps"],
    }
    if "roundAccuracy" in c:
        out["roundAccuracy"] = c["roundAccuracy"]
    return out


def _spread(values: list[float]) -> dict:
    return {"mean": statistics.fmean(values), "sd": statistics.stdev(values) if len(values) > 1 else None, "n": len(values), "values": values}


def model_results(family: str, released: dict, evaluations: list[dict], summaries: list[dict], artifact: dict) -> dict:
    ev = next(e for e in evaluations if e["runKey"] == released["runKey"])
    test = lambda e, path: _dig(e["cohorts"]["test"], path)  # noqa: E731
    return {
        "family": family,
        "title": TITLES[family],
        "parameters": ev["footprint"]["parameters"],
        "onnxBytes": artifact["bytes"],
        "compressedBytes": artifact["compressedBytes"],
        "released": {k: released[k] for k in ("runKey", "seed", "bestEpoch", "epochsRun", "trainSeconds")},
        "seeds": [
            {
                "seed": e["seed"],
                "valCellAccuracy": next(s["selection"]["value"] for s in summaries if s["runKey"] == e["runKey"]),
                "testCellAccuracy": test(e, "oneShot.masked.cellAccuracy.value"),
                "testExactMatch": test(e, "oneShot.masked.exactMatch.value"),
                "testGreedySolve": test(e, "greedy.solveRate.value"),
            }
            for e in sorted(evaluations, key=lambda e: e["seed"])
        ],
        "acrossSeeds": {
            k: _spread([test(e, p) for e in evaluations])
            for k, p in (("testCellAccuracy", "oneShot.masked.cellAccuracy.value"), ("testExactMatch", "oneShot.masked.exactMatch.value"), ("testGreedySolve", "greedy.solveRate.value"))
        },
        "cohorts": {name: compact_cohort(c) for name, c in ev["cohorts"].items()},
        "calibration": {k: ev["cohorts"]["test"]["oneShot"][k]["calibration"] for k in ("raw", "masked")},
        "breakdown": ev.get("breakdown", {}),
        "notebookLatency": ev["footprint"]["latency"],
    }


def policy_results(summary: dict, evaluation: dict, artifact: dict) -> dict:
    return {
        "family": "policy",
        "title": TITLES["policy"],
        "parameters": summary["parameters"],
        "onnxBytes": artifact["bytes"],
        "compressedBytes": artifact["compressedBytes"],
        "released": {"runKey": summary["runKey"], "seed": summary["seed"], "iterations": summary["iterations"], "bestIteration": summary["bestIteration"], "trainSeconds": summary["trainSeconds"]},
        "selection": summary["selection"],
        "rl": summary["config"]["rl"],
        "cohorts": evaluation["cohorts"],
    }


def _dig(obj: dict, path: str):
    for k in path.split("."):
        obj = obj[k]
    return obj


def _pct(m: dict | None) -> str:
    if not m or m.get("value") is None:
        return "n/a"
    lo, hi = m.get("lo"), m.get("hi")
    ci = f" (95% CI {lo * 100:.1f}–{hi * 100:.1f})" if lo is not None and hi is not None else ""
    return f"{m['value'] * 100:.1f}%{ci}"


def model_card(entry: dict, res: dict, corpus: dict, plan_id: str) -> str:
    lines = [f"# Model card: {entry['id']} {entry['version']}", ""]
    lines += [
        f"{res['title']} trained by the Sudoku Lab research pipeline (plan `{plan_id}`). "
        "It predicts a digit distribution for every cell of a Sudoku board. It is a research artifact for the Neural Lab, "
        "not a solver: every board it completes is checked by the classical validator, and the neural-guided solver keeps "
        "exact search underneath.",
        "",
        "## Details",
        "",
        f"- Family: {entry['family']}; parameters: {entry['parameters']:,}; ONNX file: {entry['bytes']:,} bytes "
        f"({entry['compressedBytes']:,} gzip).",
        f"- Input: `cells` {entry['inputShape']} ({entry['inputSchema']}). Outputs: "
        + ", ".join(f"`{o['name']}` {o['shape']} ({o['schema']})" for o in entry["outputs"])
        + ".",
        f"- Architecture: `{entry['architectureConfig']}`.",
        f"- License: {entry['license']}.",
        "",
        "## Training data",
        "",
        f"Corpus `{corpus['id']}` (SHA-256 `{corpus['sha256'][:16]}…`, split hash `{corpus['splitHash'][:16]}…`), generated by this "
        "project's own seeded generator (gen-2 dig, rated with rating-1). Splits are grouped by the canonical form of each "
        "solution grid and stratified by rating label and clue band. Training used "
        f"{corpus['bySplit']['train']:,} puzzles with symmetry augmentation and, for half the samples, extra cells revealed "
        "from the solution (partially revealed solutions, not human solving paths). Puzzles that rating-1 cannot finish were never trained on.",
        "",
    ]
    if res["family"] == "policy":
        t = res["cohorts"].get("test", {})
        lines += [
            "## Training and evaluation",
            "",
            f"PPO with a masked action distribution; reward +1 for a completed board, −1 for a dead end, 0 otherwise (no solution digits). "
            f"{res['released']['iterations']} iterations; checkpoint selected on validation success at iteration {res['released']['bestIteration']}.",
            "",
            "| Test policy | Success | Dead end | Mean actions |",
            "| --- | --- | --- | --- |",
        ]
        for mode in ("argmax", "sample", "randomLegalBaseline"):
            if mode in t:
                m = t[mode]
                lines.append(f"| {mode} | {_pct(m['successRate'])} | {_pct(m['deadEndRate'])} | {m['meanActions']:.1f} |")
        lines += ["", "The random legal policy is an untrained baseline for comparison.", ""]
    else:
        test = res["cohorts"]["test"]
        lines += [
            "## Training",
            "",
            f"Seeds trained: {', '.join(str(s['seed']) for s in res['seeds'])}. Released seed {res['released']['seed']} "
            f"(highest validation masked cell accuracy), best epoch {res['released']['bestEpoch']} of {res['released']['epochsRun']}.",
            "",
            "## Evaluation (held-out test split, released seed)",
            "",
            f"- Cell accuracy (masked argmax): {_pct(test['cellAccuracyMasked'])}; raw argmax: {_pct(test['cellAccuracyRaw'])}.",
            f"- One-shot exact match (masked): {_pct(test['exactMatchMasked'])}; boards with a constraint violation (raw): {_pct(test['violationRateRaw'])}.",
            f"- Greedy masked decoding, verified solves: {_pct(test['greedySolve'])}.",
            f"- NLL raw {test['nllRaw']['value']:.3f}, masked {test['nllMasked']['value']:.3f}; ECE raw {test['eceRaw']:.3f}, masked {test['eceMasked']:.3f} (15 equal-width bins).",
            "",
            "| Cohort | Puzzles | Cell accuracy | Exact match | Greedy solves |",
            "| --- | --- | --- | --- | --- |",
        ]
        for name, c in res["cohorts"].items():
            lines.append(f"| {name} | {c['puzzles']:,} | {_pct(c['cellAccuracyMasked'])} | {_pct(c['exactMatchMasked'])} | {_pct(c['greedySolve'])} |")
        spread = res["acrossSeeds"]["testExactMatch"]
        if spread["n"] > 1:
            lines += ["", f"Across {spread['n']} seeds, test exact match {spread['mean'] * 100:.1f}% (sd {spread['sd'] * 100:.1f} points)."]
        else:
            lines += ["", "Single seed: treat these results as exploratory."]
        lines.append("")
    lines += [
        "## Limitations",
        "",
        "- The corpus follows the generator's natural difficulty mix, which is mostly Easy under rating-1; harder cohorts are small.",
        "- Boards with player mistakes are outside the training distribution; the Neural Lab flags them.",
        "- Accuracy, attention or per-round outputs do not show that the model reasons the way a person or a deduction engine does.",
        "- Metrics were measured once on the test split after selection on validation; differences between models are not tested for significance here.",
        "",
        "## Reproduce",
        "",
        "```",
        "npm run research:corpus && npm run research:bundle",
        "# train in research/notebooks/train-launch-models.ipynb, then:",
        "npm run models:import -- sudoku-lab-training-outputs-<plan>.zip",
        "```",
        "",
    ]
    return "\n".join(lines)
