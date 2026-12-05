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
 * Four rank names and a 200-character MOTD cap are here rather than in the
 * kit because the wire schema is built from them, so they are the protocol's
 * limits rather than a game's rules. A kit with other ranks is a protocol
 * change, not a swap; see the roadmap's `ES5v` note.
 */

import { z } from "zod";

export const GUILD_MOTD_MAX = 200;

export const GUILD_RANKS = ["leader", "officer", "member", "recruit"] as const;
export type GuildRank = (typeof GUILD_RANKS)[number];

export const GuildOpSchema = z
  .object({
    kind: z.literal("guild"),
    op: z.enum(["create", "invite", "accept", "leave", "kick", "setRank", "motd"]),
    /** create: the guild name; invite, kick, setRank: the character. */
    name: z.string().trim().min(1).max(32).optional(),
    tag: z.string().trim().min(1).max(8).optional(),
    rank: z.enum(GUILD_RANKS).optional(),
    text: z.string().max(GUILD_MOTD_MAX).optional(),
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
