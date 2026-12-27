/** sectorDistance: metres from a point to the nearest edge of a sector's square, 0 inside it. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sectorDistance } from "../../src/net/interest.js";
import { SECTOR_SIZE } from "../../src/net/sector.js";
import { GLOBAL_SECTOR } from "@mmo-engine/protocol";

describe("sectorDistance", () => {
  const S = SECTOR_SIZE;
  it("is 0 inside the sector and on its edge", () => {
    assert.equal(sectorDistance("0,0", S / 2, S / 2), 0);
    assert.equal(sectorDistance("0,0", 0, S), 0);
    assert.equal(sectorDistance("-1,-1", -1, -1), 0);
  });
  it("is the straight distance to the nearer side along one axis", () => {
    assert.equal(sectorDistance("0,0", S + 10, S / 2), 10);
    assert.equal(sectorDistance("2,0", 5, 1), 2 * S - 5);
  });
  it("is the distance to the corner off both axes", () => {
    assert.equal(sectorDistance("0,0", S + 3, S + 4), 5);
    assert.equal(sectorDistance("0,0", -6, -8), 10);
  });
  it("is 0 for the global sector", () => {
    assert.equal(sectorDistance(GLOBAL_SECTOR, 1e6, -1e6), 0);
  });
});
