/**
 * Check published models in the browser's runtime (onnxruntime-web's
 * WebAssembly backend, run under Node) against the parity fixtures written by
 * the research import step. Inputs are encoded by the app's own TypeScript
 * feature code, so this covers the full browser path except the worker.
 *
 * For every model in the manifest: byte size and SHA-256 match, input and
 * output names and shapes match the manifest, and every output agrees with
 * PyTorch on the fixture boards within the export tolerance.
 *
 * Usage: npx tsx scripts/verify-models.ts [--models public/models] [--parity <dir>]
 * (default parity dir: research/results/<plan>/parity)
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web";
import { decodeBoard } from "../src/domain/sudoku/core";
import { type FeatureSchema, encodeCells } from "../src/ml/features";
import { ModelManifestSchema } from "../src/ml/manifest";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const modelsDir = arg("--models") ?? "public/models";
const manifest = ModelManifestSchema.parse(
  JSON.parse(readFileSync(join(modelsDir, "manifest.json"), "utf8")),
);
const parityDir =
  arg("--parity") ?? join("research", "results", manifest.plan, "parity");
const ROUNDING = 1e-6;

ort.env.wasm.numThreads = 1;

type Sample = { shape: number[]; stride: number; values: number[] };
type Fixture = {
  tolerance: number;
  fixture: {
    features: FeatureSchema;
    output: string;
    boards: string[];
    values: number[][];
    others?: Record<string, Sample>[];
  };
};

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.error(`  FAIL ${msg}`);
};

async function main(): Promise<void> {
  for (const m of manifest.models) {
    const file = join(modelsDir, m.artifact.replace(/^\/models\//, ""));
    const bytes = readFileSync(file);
    console.log(`${m.id} ${m.version} (${m.family}, ${m.status})`);
    if (bytes.length !== m.bytes)
      fail(`size ${bytes.length} != manifest ${m.bytes}`);
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (sha !== m.sha256) fail(`sha256 ${sha} != manifest ${m.sha256}`);

    const session = await ort.InferenceSession.create(new Uint8Array(bytes), {
      executionProviders: ["wasm"],
    });
    if (session.inputNames.join() !== "cells")
      fail(`inputs ${session.inputNames.join()}`);
    const expected = m.outputs.map((o) => o.name);
    if (session.outputNames.join() !== expected.join())
      fail(`outputs ${session.outputNames.join()} != ${expected.join()}`);

    const fx = JSON.parse(
      readFileSync(join(parityDir, `${m.id}.json`), "utf8"),
    ) as Fixture;
    if (fx.fixture.features !== m.inputSchema)
      fail(`fixture features ${fx.fixture.features} != ${m.inputSchema}`);
    const tol = fx.tolerance + ROUNDING;
    const worst: Record<string, number> = {};
    for (const [k, b] of fx.fixture.boards.entries()) {
      const x = encodeCells(decodeBoard(b), m.inputSchema as FeatureSchema);
      const out = await session.run({
        cells: new ort.Tensor("float32", x, m.inputShape),
      });
      for (const spec of m.outputs) {
        const t = out[spec.name];
        if (t.dims.join() !== spec.shape.join())
          fail(`${spec.name} dims ${t.dims.join()} != ${spec.shape.join()}`);
        const got = t.data as Float32Array;
        const ref =
          spec.name === fx.fixture.output
            ? { stride: 1, values: fx.fixture.values[k] }
            : fx.fixture.others?.[k]?.[spec.name];
        if (!ref) {
          fail(`no reference for ${spec.name}`);
          continue;
        }
        let d = 0;
        ref.values.forEach(
          (v, j) => (d = Math.max(d, Math.abs(got[j * ref.stride] - v))),
        );
        worst[spec.name] = Math.max(worst[spec.name] ?? 0, d);
      }
    }
    for (const [name, d] of Object.entries(worst)) {
      const ok = d <= tol;
      if (!ok)
        fail(
          `${name} max |diff| ${d.toExponential(2)} > ${tol.toExponential(2)}`,
        );
      console.log(
        `  ${name}: max |diff| ${d.toExponential(2)} ${ok ? "ok" : ""}`,
      );
    }
    await session.release();
  }

  if (failures) {
    console.error(`${failures} check(s) failed`);
    process.exit(1);
  }
  console.log(
    `all ${manifest.models.length} models match their parity fixtures in onnxruntime-web ${ort.env.versions.web}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
