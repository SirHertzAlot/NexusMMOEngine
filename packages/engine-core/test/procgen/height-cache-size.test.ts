/**
 * Terrain height caches hold the loaded world (PF11). With 300 players spread
 * over a 49x49-chunk world, the shared source's 1,024 chunks and
 * CharacterSystem's 64 were smaller than what a tick reads, so lookups missed
 * every tick and went to the tile store (SQLite) or the generator.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CharacterSystem, createCachedChunkSource, type ChunkDataSource } from "../../src/index.js";

function counting(): ChunkDataSource & { calls: number } {
  return {
    calls: 0,
    chunkSamples: 256,
    generateChunk(seed, cx, cz, lod, out) {
      this.calls++;
      out.fill(Number(seed % 1000n) + cx * 0.001 + cz * 0.000001 + lod * 100);
    },
  };
}

test("the shared cache keeps a whole 49x49-chunk world resident", () => {
  const inner = counting();
  const cached = createCachedChunkSource(inner);
  const out = new Float32Array(256);
  for (let pass = 0; pass < 2; pass++) for (let cx = -24; cx <= 24; cx++) for (let cz = -24; cz <= 24; cz++) cached.generateChunk(7n, cx, cz, 0, out);
  assert.equal(inner.calls, 49 * 49, "each chunk generated once");
});

test("seeds, levels of detail and negative coordinates are separate entries", () => {
  const inner = counting();
  const cached = createCachedChunkSource(inner);
  const got = (seed: bigint, cx: number, cz: number, lod: number): number => {
    const out = new Float32Array(256);
    cached.generateChunk(seed, cx, cz, lod, out);
    return out[0];
  };
  const cases: Array<[bigint, number, number, number]> = [[7n, 1, 2, 0], [8n, 1, 2, 0], [7n, 1, 2, 1], [7n, -1, 2, 0], [7n, 1, -2, 0], [7n, 2, 1, 0], [2n ** 63n + 5n, 1, 2, 0]];
  const first = cases.map((c) => got(...c));
  assert.equal(inner.calls, cases.length);
  assert.deepEqual(cases.map((c) => got(...c)), first, "served from cache, each its own");
  assert.equal(inner.calls, cases.length);
  assert.equal(new Set(first).size, cases.length, "no two cases share an entry");
});

test("CharacterSystem reads each chunk's heights once with 300 players in 300 chunks", () => {
  const inner = counting();
  const sys = new CharacterSystem({ chunkSource: inner, worldSeed: 1n });
  for (let tick = 0; tick < 3; tick++) for (let i = 0; i < 300; i++) sys.groundHeight((i % 20) * 16 + 3, Math.floor(i / 20) * 16 + 5);
  assert.equal(inner.calls, 300);
});
