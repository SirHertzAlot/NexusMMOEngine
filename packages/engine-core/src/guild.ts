/**
 * Guild vocabulary: what a guild op looks like on the wire, what a guild
 * record holds, and the storage interface one writes through.
 *
 * The rules themselves left at `ES5v` — `GuildBook`, the member limit, the
 * invite timeout and the SQLite store are `@mmo-engine/kit-social` now, and
 * the gateway reaches whatever implements `GuildBookApi` (`net/social.ts`).
 * What stays is what the engine itself still handles: the schema it parses a
 * client message with, the result shape it replies from, and the record its
 * world store syncs between regions (`world/social-sync.ts`).
 *
 * `ES5v` left four rank names and a 200-character MOTD cap behind here,
 * because the wire schema was built from them — which made a fifth rank a
 * protocol change rather than a swap. `ES8a` took the list out. What the wire
 * states now is a *format*: a rank is a short non-empty string and the
 * engine has no opinion on which ones exist, so an unknown rank parses, the
 * kit refuses it in its own words, and the engine passes that refusal on.
 * The caps below are what the wire can afford, not what a guild should
 * allow; `@mmo-engine/kit-social` keeps this game's 200 as its own rule and
 * `social.json` moves it.
 */

import { z } from "zod";
import { GUILD_MOTD_WIRE_MAX, GUILD_RANK_WIRE_MAX, type GuildRank } from "@mmo-engine/protocol";

export { GUILD_MOTD_WIRE_MAX, GUILD_RANK_WIRE_MAX };
export type { GuildRank };

export const GuildOpSchema = z
  .object({
    kind: z.literal("guild"),
    op: z.enum(["create", "invite", "accept", "leave", "kick", "setRank", "motd"]),
    /** create: the guild name; invite, kick, setRank: the character. */
    name: z.string().trim().min(1).max(32).optional(),
    tag: z.string().trim().min(1).max(8).optional(),
    rank: z.string().trim().min(1).max(GUILD_RANK_WIRE_MAX).optional(),
    text: z.string().max(GUILD_MOTD_WIRE_MAX).optional(),
  })
  .strict()
  .refine(
    (m) => {
      const name = m.name !== undefined;
      const tag = m.tag !== undefined;
      const rank = m.rank !== undefined;
      const text = m.text !== undefined;
      switch (m.op) {
        case "create":
          return name && tag && !rank && !text;
        case "invite":
        case "kick":
          return name && !tag && !rank && !text;
        case "setRank":
          return name && rank && !tag && !text;
        case "motd":
          return text && !name && !tag && !rank;
        default:
          return !name && !tag && !rank && !text;
      }
    },
    { message: "wrong fields for this guild op" },
  );

export interface GuildMemberInfo {
  name: string;
  rank: GuildRank;
  online: boolean;
}
export interface GuildLogEntry {
  at: number;
  text: string;
}

/** What a guild op did: `notify` are the display names whose view changed. */
export type GuildResult = { ok: true; notify: string[] } | { ok: false; reason: string };

interface Member {
  key: string;
  name: string;
  rank: GuildRank;
  joinedAt: number;
}
interface Guild {
  id: number;
  name: string;
  tag: string;
  motd: string;
  /** Join order: the longest-standing member is first. */
  members: Member[];
  log: GuildLogEntry[];
}

/** Persisted shape of one guild (no log; entries are appended separately). */
export interface GuildRecord {
  id: number;
  name: string;
  tag: string;
  motd: string;
  members: Array<{ name: string; rank: GuildRank; joinedAt: number }>;
}

/** Synchronous write-through storage; the kit's `memoryGuildStore` is the default. */
export interface GuildStore {
  loadAll(): { guilds: GuildRecord[]; log: Array<{ guild: number; at: number; text: string }> };
  saveGuild(g: GuildRecord): void;
  deleteGuild(id: number): void;
  /** Keeps the newest `keep` lines of the guild (the book's default). */
  appendLog(guild: number, at: number, text: string, keep?: number): void;
}
