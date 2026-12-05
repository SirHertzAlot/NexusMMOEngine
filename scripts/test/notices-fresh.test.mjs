// `NOTICES.md` is generated, and `gen-notices.mjs --check` is the guard that
// says so. Until `DEP2` nothing ran that guard: it had been failing since
// `#744` moved `physx-js-webidl` into `apps/client`'s dependencies, because
// a package entering the production tree changes the generated list and
// nobody regenerated. A guard nothing runs is a guard that is already red,
// so this file runs it, and proves it can still fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GEN = path.join("scripts", "gen-notices.mjs");
const read = (p) => readFileSync(path.join(ROOT, p), "utf8");

const check = (cwd) => spawnSync(process.execPath, [GEN, "--check"], { cwd, encoding: "utf8" });

test("NOTICES.md is current: the generator's own check passes", () => {
  const run = check(ROOT);
  assert.equal(
    run.status,
    0,
    `NOTICES.md is stale — run: node ${GEN}\n${run.stderr}${run.stdout}`,
  );
});

test("the check is a real gate: it fails on a stale NOTICES.md", () => {
  // Against a copy, so a failing assertion cannot leave the repo's own
  // NOTICES.md edited.
  const dir = mkdtempSync(path.join(tmpdir(), "notices-gate-"));
  try {
    mkdirSync(path.join(dir, "scripts"), { recursive: true });
    cpSync(path.join(ROOT, GEN), path.join(dir, GEN));
    cpSync(path.join(ROOT, "package-lock.json"), path.join(dir, "package-lock.json"));
    cpSync(
      path.join(ROOT, "scripts", "notices-preamble.md"),
      path.join(dir, "scripts", "notices-preamble.md"),
    );
    // The generator appends five in-tree licence texts by path.
    for (const rel of [
      "packages/addons/physics/third_party/JoltPhysics/LICENSE",
      "packages/addons/geometry/third_party/manifold/LICENSE",
      "packages/addons/picg/third_party/CDT/LICENSE",
      "packages/addons/navigation/third_party/RecastNavigation/License.txt",
      "packages/addons/geometry/third_party/Clipper2/LICENSE",
    ]) {
      mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
      cpSync(path.join(ROOT, rel), path.join(dir, rel));
    }

    // Generated from the same inputs, the copy passes.
    cpSync(path.join(ROOT, "NOTICES.md"), path.join(dir, "NOTICES.md"));
    assert.equal(check(dir).status, 0, "the copied tree should start clean");

    // One edited line is enough to fail it.
    writeFileSync(
      path.join(dir, "NOTICES.md"),
      read("NOTICES.md").replace("# Third-party notices", "# Third-party notices (edited)"),
    );
    const stale = check(dir);
    assert.equal(stale.status, 1, "an edited NOTICES.md must fail the check");
    assert.match(stale.stderr, /out of date/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the NVIDIA PhysX notice the client owes is in both files (DEP2 G3)", () => {
  // `physx-js-webidl` is MIT and carries that licence, but its `.wasm` has
  // PhysX compiled into it and the package ships no licence for the PhysX
  // inside. BSD-3-Clause asks a binary redistribution to reproduce the
  // notice, the conditions and the disclaimer, so neither half may go
  // missing without this failing.
  const notices = read("NOTICES.md");
  assert.match(notices, /NVIDIA PhysX \| 5\.12\.0 \| BSD-3-Clause/);
  assert.match(notices, /© 2008-2025, NVIDIA Corporation/);

  const client = read(path.join("apps", "client", "THIRD_PARTY_NOTICES.md"));
  assert.match(client, /^BSD 3-Clause License$/m);
  assert.match(client, /^Copyright \(c\) 2008-2025, NVIDIA Corporation$/m);
  for (const clause of [
    /Redistributions of source code must retain the above copyright/,
    /Redistributions in binary form must reproduce the above copyright/,
    /Neither the name of NVIDIA CORPORATION nor the names of its/,
  ]) {
    assert.match(client, clause);
  }
  assert.match(client, /THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS "AS IS"/);
});

test("the vendored skill sets' MIT texts carry their recorded holders (DEP2 G6)", () => {
  // These two were vendored without their upstream LICENSE files. The texts
  // beside them are the MIT template with the holders this repo recorded,
  // which `UPSTREAM-PROVENANCE.md` states plainly — a notices file that
  // cannot tell a fetched text from a reconstructed one is worth less.
  for (const [rel, holder] of [
    [".agents/skills/LICENSE-open-3d-skills.txt", "exploraX"],
    [".agents/skills/3dviz-pro-max/LICENSE", "Viettranx"],
  ]) {
    const text = read(rel);
    assert.match(text, /^MIT License$/m, `${rel} should be the MIT text`);
    assert.ok(text.includes(`Copyright (c) 2026 ${holder}`), `${rel} should name ${holder}`);
    assert.match(text, /and\/or sell\ncopies of the Software/, `${rel} should be unabridged`);
  }
  assert.match(
    read(".agents/skills/UPSTREAM-PROVENANCE.md"),
    /not byte copies|rather than byte copies/,
    "the provenance note must say these texts were not fetched from upstream",
  );
});
