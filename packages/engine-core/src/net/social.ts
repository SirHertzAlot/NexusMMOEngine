/**
 * What the gateway asks of a game's guilds, parties and friend lists
 * (roadmap `ES5u`).
 *
 * This is the run-up `ES5e`, `ES5i`–`ES5m`, `ES5o`, `ES5q` and `ES5s` each
 * did before their kit's files moved, and it is the last one owed: the
 * gateway *constructed* `GuildBook`, `PartyBook` and `FriendBook` itself,
 * which is the hardest knot in the engine, because you cannot ask for
 * something by name and also be the one who decides how it is built.
 *
 * Thirty-six members across the three, reached through three fields on the
 * gateway. Written out here rather than inferred from the classes, for the
 * same reason the ports are written out: this file is the contract, and a
 * game that wants a different idea of a guild implements it instead of
 * subclassing ours. The interfaces are deliberately *named after the
 * classes*. That is not a coupling — it is the shape `QuestService` set at
 * `ES5o`: the host declares what it calls, the engine's own implementation
 * happens to answer to the same name, and a replacement does not have to.
 *
 * Each is optional on the gateway. A gateway given none of them has no
 * guilds, no parties and no friend lists, and says so with a reason rather
 * than throwing — the rule the ports and the dungeon slots already follow:
 * absent is a feature this server lacks, never an error. Before `ES5u` a
 * gateway with no social module silently got in-memory books, so guilds
 * worked and quietly did not persist; `modules/social/` builds them now, and
 * a server without that module says "guilds are not enabled here".
 */

import type { GuildLogEntry, GuildMemberInfo, GuildRank, GuildResult } from "../guild.js";
import type { PartyMember, PartyResult } from "../party.js";
import type { FriendResult } from "../friends.js";

/** How a new guild or party gets its id in fleet mode (PL3c); null: none to hand out right now. */
export type IdSource = (() => number | null) | null;

/** The guilds, as the gateway asks for them. `GuildBook` is the engine's own. */
export interface GuildBookApi {
  /** Fleet mode: where a new guild's id comes from. Unset: counted locally. */
  ids: IdSource;
  /** Read every guild again from the store; invites and who is online stay. */
  reload(): void;
  /** `[TAG] ` for a member's name, or "" — what a chat line is prefixed with. */
  tagOf(name: string): string;
  guildName(name: string): string | null;
  rankOf(name: string): GuildRank | null;
  /**
   * This game's rank ladder, lowest first (ES8a). The gateway only forwards
   * it to the client, which needs the order to offer a promotion; the engine
   * reads nothing into the names. A book with no notion of ranks answers
   * with an empty list.
   */
  ranks(): readonly GuildRank[];
  /** Everyone in this player's guild, by display name (empty: none). */
  guildOf(name: string): string[];
  members(name: string): GuildMemberInfo[];
  motd(name: string): string;
  logFor(name: string): GuildLogEntry[];
  pendingInvite(name: string): { from: string; guild: string } | null;
  create(founder: string, name: string, tag: string): GuildResult;
  invite(from: string, to: string): GuildResult;
  accept(name: string): GuildResult;
  leave(name: string): GuildResult;
  kick(actor: string, target: string): GuildResult;
  setRank(actor: string, target: string, rank: GuildRank): GuildResult;
  setMotd(actor: string, text: string): GuildResult;
  /** A rules reload swapped the limits (social.json `guild`). */
  setRules(r: { max: number; inviteSeconds: number; motdMax: number; logKeep: number }): void;
  setOnline(name: string, on: boolean): void;
  /** Drop expired invites. */
  sweep(): void;
}

/** The parties, as the gateway asks for them. `PartyBook` is the engine's own. */
export interface PartyBookApi {
  /** Fleet mode: where a new party's id comes from. Unset: counted locally. */
  ids: IdSource;
  reload(): void;
  /** Everyone in this player's party, by display name (empty: none). */
  partyOf(name: string): string[];
  members(name: string): PartyMember[];
  pendingInvite(name: string): { from: string } | null;
  invite(from: string, to: string): PartyResult;
  accept(name: string): PartyResult;
  leave(name: string): PartyResult;
  kick(leader: string, target: string): PartyResult;
  promote(leader: string, target: string): PartyResult;
  /** A rules reload swapped the limits (social.json `party`). */
  setRules(r: { max: number; inviteSeconds: number; offlineMinutes: number }): void;
  setOnline(name: string, online: boolean): void;
  /** Drop expired invites and parties whose members have all been away too long; answers whose view changed. */
  sweep(): string[];
}

/** The friend lists, as the gateway asks for them. `FriendBook` is the engine's own. */
export interface FriendBookApi {
  reload(): void;
  add(owner: string, friend: string): FriendResult;
  remove(owner: string, friend: string): boolean;
  list(owner: string): string[];
  /** Who has this player on their list — the ones told when they come online. */
  watchers(name: string): string[];
}

/** The refusal a server with no social module gives, once, in one place. */
const OFF = (what: string): { ok: false; reason: string } => ({ ok: false, reason: `${what} are not enabled here` });

/**
 * A gateway with no guilds. Every question answers empty and every op is
 * refused with a reason, which a client shows and nobody is moved by.
 */
export const NO_GUILDS: GuildBookApi = {
  ids: null,
  reload: () => undefined,
  tagOf: () => "",
  guildName: () => null,
  rankOf: () => null,
  ranks: () => [],
  guildOf: () => [],
  members: () => [],
  motd: () => "",
  logFor: () => [],
  pendingInvite: () => null,
  create: () => OFF("guilds"),
  invite: () => OFF("guilds"),
  accept: () => OFF("guilds"),
  leave: () => OFF("guilds"),
  kick: () => OFF("guilds"),
  setRank: () => OFF("guilds"),
  setMotd: () => OFF("guilds"),
  setRules: () => undefined,
  setOnline: () => undefined,
  sweep: () => undefined,
};

/** A gateway with no parties. */
export const NO_PARTIES: PartyBookApi = {
  ids: null,
  reload: () => undefined,
  partyOf: () => [],
  members: () => [],
  pendingInvite: () => null,
  invite: () => OFF("parties"),
  accept: () => OFF("parties"),
  leave: () => OFF("parties"),
  kick: () => OFF("parties"),
  promote: () => OFF("parties"),
  setRules: () => undefined,
  setOnline: () => undefined,
  sweep: () => [],
};

/** A gateway with no friend lists. */
export const NO_FRIENDS: FriendBookApi = {
  reload: () => undefined,
  add: () => "off",
  remove: () => false,
  list: () => [],
  watchers: () => [],
};
