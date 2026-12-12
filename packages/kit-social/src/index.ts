/**
 * `@mmo-engine/kit-social`: who a character knows — the sixth and last of the
 * engine's kits.
 *
 * Six files. They were in `@mmo-engine/engine-core` until `ES5u` took the
 * engine's last hold on them, and that hold was a harder one than the kits
 * before it: the gateway did not merely *name* `GuildBook`, `PartyBook` and
 * `FriendBook`, it constructed all three. A thing you build is a thing whose
 * shape you have already decided. `ES5u` wrote out the thirty-eight members
 * it reached through as `GuildBookApi`, `PartyBookApi` and `FriendBookApi`,
 * and had `modules/social/` publish a factory the host calls instead. What
 * was left here was the location.
 *
 * Nothing in the engine imports this package. A game picks it up, forks it,
 * replaces a book and keeps the others, or ignores all of it and writes its
 * own — see the README for what each of those costs.
 *
 * ## What is in it
 *
 * | Export | What it does |
 * | --- | --- |
 * | `GuildBook` | Four ranks, 500 members, one guild per character, a MOTD and an officers' log |
 * | `PartyBook` | Six members, the leader invites and promotes, invites lapse, logouts time out |
 * | `FriendBook` | A hundred names a character follows, kept across a restart |
 * | `SqliteGuildStore`, `SqlitePartyStore`, `SqliteFriendStore` | What each writes through to, plus the three memory stores for a harness |
 *
 * The numbers are the kit's: `GUILD_MAX`, `GUILD_INVITE_TTL_MS`,
 * `GUILD_LOG_KEEP`, `PARTY_MAX`, `INVITE_TTL_MS`, `OFFLINE_TTL_MS` and
 * `FRIEND_LIMIT` are all exported and all editable without touching the
 * engine.
 *
 * ## What the engine keeps
 *
 * Four things, each on the engine's side because neither this kit nor any
 * replacement owns them:
 *
 * - **The wire schemas** — `GuildOpSchema`, `PartyOpSchema`, `FriendSchema`,
 *   with the bounds the wire itself affords (`GUILD_RANK_WIRE_MAX`,
 *   `GUILD_MOTD_WIRE_MAX`). The gateway parses a client's message before
 *   anything here sees it, so those are the protocol's limits rather than a
 *   game's rules. Since `ES8a` they are a *format* and not a list: the rank
 *   names and the 200-character MOTD are this kit's (`guild.ts`), an unknown
 *   rank parses and `setRank` refuses it, so a kit with other rank names is
 *   a swap and not a protocol change.
 * - **The records and stores** — `GuildRecord`, `GuildStore`, `PartyRecord`,
 *   `PartyStore`. `world/social-sync.ts` stays in the engine, because a
 *   region's guilds are a hot cache of the world server's copy and that
 *   syncing is infrastructure; it names these.
 * - **`SocialStore`** and its SQLite implementation. A friends list and a
 *   block list are kept in the same file, and blocking is the gateway's own
 *   rather than a game's, so the store stays where the block list is.
 * - **The three book interfaces** — `GuildBookApi`, `PartyBookApi`,
 *   `FriendBookApi` and their absent forms, in `engine-core/src/net/social.ts`.
 *
 * A game that replaces this kit writes against those four and nothing else.
 */

export { GUILD_INVITE_TTL_MS, GUILD_LOG_KEEP, GUILD_MAX, GUILD_MOTD_MAX, GUILD_RANKS, GuildBook, type SocialGuildRank, memoryGuildStore } from "./guild.js";
export { INVITE_TTL_MS, OFFLINE_TTL_MS, PARTY_MAX, PartyBook, memoryPartyStore } from "./party.js";
export { FRIEND_LIMIT, FriendBook, type FriendStore, memoryFriendStore } from "./friends.js";
export { SqliteGuildStore } from "./guild-store.js";
export { SqlitePartyStore } from "./party-store.js";
export { SqliteFriendStore } from "./friend-store.js";
