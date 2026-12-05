/**
 * Party vocabulary: what a party op looks like on the wire, what a party
 * record holds, and the storage interface one writes through.
 *
 * The rules left at `ES5v`: `PartyBook`, the six-member limit, the invite
 * timeout and the SQLite store are `@mmo-engine/kit-social` now, and the
 * gateway reaches whatever implements `PartyBookApi` (`net/social.ts`). What
 * stays is what the engine still handles itself — the schema it parses a
 * client message with, the result shape it replies from, and the record its
 * world store syncs between regions (`world/social-sync.ts`).
 */

import { z } from "zod";

export const PartyOpSchema = z
  .object({
    kind: z.literal("party"),
    op: z.enum(["invite", "accept", "leave", "kick", "promote"]),
    name: z.string().trim().min(1).max(32).optional(),
  })
  .strict()
  .refine((m) => (m.op === "accept" || m.op === "leave") === (m.name === undefined), {
    message: "invite, kick and promote need a name; accept and leave must not have one",
  });

export interface PartyMember {
  name: string;
  leader: boolean;
  online: boolean;
}

/** What a party op did: `notify` are the display names whose view changed. */
export type PartyResult = { ok: true; notify: string[] } | { ok: false; reason: string };

/** A stored party: member keys in join order, with their display names. */
export interface PartyRecord {
  id: number;
  leader: string;
  members: Array<{ key: string; name: string }>;
}

/** Synchronous write-through storage; the kit's `memoryPartyStore` is the default. */
export interface PartyStore {
  loadAll(): PartyRecord[];
  saveParty(p: PartyRecord): void;
  deleteParty(id: number): void;
}
