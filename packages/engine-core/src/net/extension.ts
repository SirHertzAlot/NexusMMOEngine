/**
 * Gateway extensions: features that talk to players over the gateway but
 * live outside it (quests and dialog first). An extension owns one 0x11
 * `kind`: the gateway hands it every message of that kind from a character
 * in the world, and tells it when the character enters and leaves. It
 * answers through the player handle, never through gateway internals.
 */

/** A character in the world, as the gateway lends it to an extension. */
export interface ExtensionPlayer {
  /** The character's id (null: an account playing without a character). */
  readonly characterId: number | null;
  /** The account (what a token for another world is issued to). */
  readonly username: string;
  readonly name: string;
  /** The avatar's entity, or -1 when it is gone. */
  entity(): number;
  send(msg: object): void;
  /** The bag changed outside the gateway: send the character its inventory. */
  refreshInventory(): void;
}

/** A gateway feature living outside the gateway: its 0x11 `kind`, its messages, and enter / leave. */
export interface GatewayExtension {
  readonly kind: string;
  onMessage(player: ExtensionPlayer, raw: unknown): void;
  onEnter?(player: ExtensionPlayer): void;
  onLeave?(player: ExtensionPlayer): void;
}

/**
 * What the gateway asks of the extension registered under `kind` `"quest"`
 * (`ES5o`).
 *
 * Three questions, all optional, because the extension answering is a
 * game's and need not offer any of them: which residents an active step has
 * pinned (so their entities ride the interest set), which NPC a resident
 * speaks for, and that a player is talking to one. The gateway asked these
 * of an inline `as unknown as { ... }` shape written out at four call sites,
 * which meant four places to keep in step and no name to look up. This is
 * that shape, once.
 *
 * Absent, or an extension that offers none of them: a quest giver is an
 * ordinary resident with an ordinary line, which is what a server with no
 * quests has always shown.
 */
export interface QuestExtension extends GatewayExtension {
  /** The residents an active step has pinned, by name. */
  pinnedResidentsOf?(characterId: number | null): string[];
  /** The NPC this resident speaks for, if it is a giver. */
  npcOfResident?(resident: string): string | undefined;
  /** This player is talking to that NPC. */
  talkAt?(player: ExtensionPlayer, npcId: string): void;
}

/**
 * What the gateway asks of an extension that answers a GM console command
 * (`ES6a`).
 *
 * The console's commands are the engine's — `teleport`, `heal`, `weather`,
 * thirty-odd of them, one branch of a switch each. One was not: `civic`.
 * The gateway imported `runCivicAdminCommand` from `civic/`, named
 * `CivicService` to cast the registered extension to, and listed `civic` in
 * its own help text, which made a game's recovery commands part of the
 * engine's console.
 *
 * An extension says which command it answers to and runs it. The switch
 * ends in a look through whatever registered, and the help line is built
 * from the fixed commands plus theirs, so a game adds a GM command without
 * touching the engine and the engine does not know what the command is for.
 *
 * Absent: `unknown admin command "civic"`, which is what a server without
 * that module should say.
 */
export interface AdminExtension extends GatewayExtension {
  /** The console word this answers to, e.g. `"civic"`. */
  readonly adminCommand?: string;
  runAdminCommand?(args: unknown, actor: string, ctx: AdminCommandContext): AdminCommandResult;
}

/** What the gateway lends an admin command: the engine's own, never a game's. */
export interface AdminCommandContext {
  /** Give a character coin through the `wallet` port; false when this server has none. */
  grantGold(characterId: number, amount: number): boolean;
  /** The tick the command ran on. */
  readonly tick: number;
}

/** A GM command's answer, as the console reports it. */
export interface AdminCommandResult {
  ok: boolean;
  message: string;
}
