/**
 * Social module — server entry.
 *
 * Builds the social domain's SQLite-backed stores — guilds, friends/blocks
 * and parties — and the three books the gateway reads them through.
 * Gateway-only (no tick systems): the manifest declares an empty systems
 * list, and server.ts reads both off ctx.stores post-assembly.
 *
 * The books come out of a factory rather than ready-made (`ES5u`), because
 * which store each should be built over is the host's call: in fleet mode
 * the world sync's tracked stores stand in front of these, and that is
 * settled after every module has run. Until `ES5u` the gateway built all
 * three itself, which meant it had to name `GuildBook`, `PartyBook` and
 * `FriendBook` — thirty-eight members it could not ask for by name because it
 * was the one deciding how they were made.
 *
 * Dependencies (via ctx.config.social): dataDir.
 */
import fs from "node:fs";
import path from "node:path";
import { SqliteGuildStore } from "../../packages/engine-core/dist/src/guild-store.js";
import { SqliteSocialStore } from "../../packages/engine-core/dist/src/social-store.js";
import { SqlitePartyStore } from "../../packages/engine-core/dist/src/party-store.js";
import { GuildBook } from "../../packages/engine-core/dist/src/guild.js";
import { PartyBook } from "../../packages/engine-core/dist/src/party.js";
import { FriendBook } from "../../packages/engine-core/dist/src/friends.js";

export function createSystems(ctx) {
  // No configured dataDir means a harness, not a server: ./data (gitignored)
  // rather than the working directory. See docs/MODULES.md, "Where a store lives".
  const configured = ctx.config?.social?.dataDir;
  const dataDir = typeof configured === "string" ? configured : "./data";
  fs.mkdirSync(dataDir, { recursive: true });

  const guildStore = new SqliteGuildStore(path.join(dataDir, "guilds.db"));
  const socialStore = new SqliteSocialStore(path.join(dataDir, "social.db"));
  const partyStore = new SqlitePartyStore(path.join(dataDir, "parties.db"));
  ctx.stores.guildStore = guildStore;
  ctx.stores.socialStore = socialStore;
  ctx.stores.partyStore = partyStore;

  // `SocialBooks` (packages/engine-core/src/services.ts): one call, three
  // books, over whichever stores the host hands in.
  ctx.stores.socialBooks = {
    open: ({ guilds, parties, social, clock }) => ({
      guilds: new GuildBook(clock, guilds),
      parties: new PartyBook(clock, parties),
      friends: new FriendBook(social),
    }),
  };

  return {};
}

export function dispose(ctx) {
  ctx.stores.guildStore?.close?.();
  ctx.stores.socialStore?.close?.();
  ctx.stores.partyStore?.close?.();
  delete ctx.stores.guildStore;
  delete ctx.stores.socialStore;
  delete ctx.stores.partyStore;
  delete ctx.stores.socialBooks;
}
