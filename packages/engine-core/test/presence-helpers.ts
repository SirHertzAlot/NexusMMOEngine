/**
 * Shared helpers for the presence service tests (PR1): a fake kind that spawns one bare entity
 * per record at its home, observers, and a world with the service wired up.
 */

import { addComponent } from "bitecs";
import { engineDefaults } from "@mmo-engine/rules";
import { SimWorld, Transform } from "../src/index.js";
import { PresenceSystem } from "../src/presence/presence-system.js";
import type { PresenceKind } from "../src/presence/kind.js";
import type { InterestRadii } from "../src/net/interest.js";

export const INTEREST: InterestRadii = { enterM: 96, leaveM: 128, farM: 400 };
export const TICK_HZ = 30;

export function fakeKind(opts: { busy?: Set<number>; cost?: number; id?: string } = {}): PresenceKind & { woken: number; slept: number } {
  const kind = {
    id: opts.id ?? "fake",
    costUnits: opts.cost ?? 1,
    systems: ["fake-system"],
    woken: 0,
    slept: 0,
    wakeRadiusM: () => INTEREST.leaveM + engineDefaults().presence.wakeMarginM,
    isIdle: (_sim: SimWorld, e: number) => !(opts.busy?.has(e) ?? false),
    wake(sim: SimWorld, store: import("../src/presence/store.js").PresenceStore, r: number) {
      kind.woken++;
      const e = sim.spawn();
      addComponent(sim.ecs, Transform, e);
      Transform.px[e] = store.homeX[r]!;
      Transform.pz[e] = store.homeZ[r]!;
      return [e];
    },
    sleep(sim: SimWorld, _s: unknown, _r: number, eids: readonly number[]) {
      kind.slept++;
      for (const e of eids) sim.despawn(e);
    },
  };
  return kind;
}

export function observerAt(sim: SimWorld, x: number, z: number): number {
  const e = sim.spawn();
  addComponent(sim.ecs, Transform, e);
  Transform.px[e] = x;
  Transform.pz[e] = z;
  return e;
}

export function setup(over: Partial<ReturnType<typeof engineDefaults>["presence"]> = {}, extra: { groundReady?: (x: number, z: number) => boolean } = {}) {
  const sim = new SimWorld();
  const observers: number[] = [];
  const rules = { ...engineDefaults().presence, ...over };
  const presence = new PresenceSystem({ rules, interest: INTEREST, observers: () => observers, tickHz: TICK_HZ, ...extra });
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      sim.currentTick++;
      presence.step(sim, 1 / TICK_HZ);
    }
  };
  return { sim, observers, presence, rules, run };
}

