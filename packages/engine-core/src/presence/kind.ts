/**
 * PresenceKind (PR1): what a kind of object supplies to take part in the presence service.
 * The service knows nothing about any kind; each kind keeps its own specifics.
 */

import type { SimWorld } from "../world.js";
import type { PresenceStore, RecordId } from "./store.js";

export type WakeReason = "observer" | "due";

export interface PresenceKind {
  /** Unique name, e.g. "creature". */
  readonly id: string;
  /** Budget units one awake member costs. */
  readonly costUnits: number;
  /** The tick systems this kind's awake objects cost (for the threshold report). */
  readonly systems: readonly string[];
  /** How near an observer must come to wake record `r`, metres. */
  wakeRadiusM(store: PresenceStore, r: RecordId): number;
  /** Whether live member `eid` may go to sleep now (not fighting, fleeing, hurt or otherwise busy). */
  isIdle(sim: SimWorld, eid: number): boolean;
  /** Spawns record `r`'s members where its formula says they are at `tick`; returns their eids. */
  wake(sim: SimWorld, store: PresenceStore, r: RecordId, tick: number, reason: WakeReason): number[];
  /** Writes back what must persist and removes the live members. */
  sleep(sim: SimWorld, store: PresenceStore, r: RecordId, eids: readonly number[], tick: number): void;
  /**
   * A scheduled check for a dormant record (a raid's conditions): "wake" wakes it whatever the
   * observers and the budget, a number is the tick to ask again, null stops asking.
   */
  due?(store: PresenceStore, r: RecordId, tick: number): "wake" | number | null;
}
