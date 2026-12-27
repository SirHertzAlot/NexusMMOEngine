/**
 * Per-client session state — multiplayer from the start (decided 2026-09-27).
 *
 * DESIGN NOTE (slice 1.1 scaffolding — no gateway logic yet; slice 1.3 builds it):
 *
 * The gateway will own one ClientSession per connection. The simulation
 * itself never sees sessions: per EDA, the gateway is a thin event
 * translator — inbound `intent` messages become sim events consumed at tick
 * start, and the sim's state-change events are batched into per-tick deltas
 * the gateway fans out. No game logic in the gateway (skill operating rule 1).
 *
 * Broadcast model for Phase 1: every connected client receives the same
 * delta stream each tick (interest management is explicitly out of scope
 * until load demands it). Per-client state exists so reconnects, slow
 * consumers, and later interest filtering have somewhere to live.
 */

import type { WireSocket } from "./net/transport.js";

export interface ClientSession {
  /** Opaque connection handle, assigned by the gateway. */
  clientId: string;
  /**
   * Server-issued session token (auth slice): the client identity for
   * reconnects inside the grace period. Empty until hello is accepted.
   */
  token: string;
  /** Player entity owned by this client (wire id), once joined. */
  playerEntity: bigint | null;
  /**
   * Last tick whose delta this client has acked. Delivery is implicitly
   * acked by subsequent deltas; a client that falls behind gets a fresh
   * full snapshot instead of an unbounded catch-up queue.
   */
  lastAckedTick: bigint;
  /** Tick of the last full snapshot sent — the baseline deltas apply to. */
  lastSnapshotTick: bigint;
  /**
   * Outbound queue: one entry per tick's delta bytes, drained by the
   * socket writer. Bounded — overflow triggers a snapshot resync, never
   * unbounded memory growth.
   */
  sendQueue: Uint8Array[];
  /** Heartbeats missed in a row; the gateway drops the client after 3. */
  missedHeartbeats: number;
  /** When the last ping was sent (0 = none yet). A heartbeat counts as
   * missed only if nothing arrived from the client since then. */
  lastPingMs: number;
  connectedAtMs: number;
  /** Live socket; null while the session is parked in the disconnect grace period. */
  socket: WireSocket | null;
  /** True once hello is accepted and welcome sent. */
  welcomed: boolean;
  /**
   * True while a hello/register is being checked (argon2 is async). A
   * connection joins once: further hellos are refused while this is set
   * and after `welcomed`.
   */
  joining: boolean;
  /**
   * Highest client_tick applied — older intents are stale, dropped, and
   * counted (never applied out of order).
   */
  lastIntentTick: bigint;
  /** Stale, foreign, or rate-limited intents dropped (diagnostic counter). */
  droppedIntents: number;
  /**
   * Ingress rate limits (roadmap T1): one token bucket per session per
   * message kind. Tokens are fractional; the refill timestamps are clock
   * ms. All scalar fields on the session: no per-message allocation.
   */
  intentTokens: number;
  intentRefillMs: number;
  pickupTokens: number;
  pickupRefillMs: number;
  /** Pickup requests dropped by the rate limiter (diagnostic counter). */
  droppedPickups: number;
  /**
   * Excess (rate-limited) messages inside the current abuse window; past
   * the max the gateway disconnects the session. The window starts at
   * violationWindowStartMs (clock ms).
   */
  violations: number;
  violationWindowStartMs: number;
  /** Clock ms of the last inbound message (heartbeat liveness). */
  lastSeenMs: number;
  /**
   * Clock ms the socket closed; null while connected. The disconnect
   * grace period runs from here — the player entity survives until it
   * elapses so a quick reconnect re-attaches seamlessly.
   */
  disconnectedAtMs: number | null;
  /** Set when the send queue overflowed: the next outbound is a full snapshot. */
  needsResync: boolean;
  /** Send-rate cap (MMO_SEND_CAP_BYTES): the session's last envelope size per tick covered, its stagger, and its state. */
  capBytes?: number; capTick?: number; capSkipNow?: boolean; capPhase?: number; capSkipped?: boolean; capWin?: number;
  /** Remote IP of the connection (auth rate limiting). */
  remoteIp: string;
  /** The account, once authenticated ("" before). */
  username: string;
  /**
   * May send admin commands (protocol 0x10): named in GatewayOptions.admins
   * or every account on a dev server. Decided once at join, from the
   * authenticated username — never from anything the client claims later.
   */
  isAdmin: boolean;
  /**
   * Authenticated and choosing a character (the client asked to): not in
   * the world yet — no entity, no deltas — until enter_world.
   */
  choosingCharacter: boolean;
  /** The character this session plays, once in the world as one. */
  character: { id: number; name: string } | null;
  /**
   * Clock ms of the last chat line per channel (roadmap S1 rate limits).
   * Missing entries never sent on that channel.
   */
  lastChatMs: Partial<Record<"say" | "yell" | "emote" | "whisper" | "party" | "guild", number>>;
  /**
   * Sector topic this session is subscribed to (Phase 5 pub/sub fan-out),
   * e.g. "sector:0,0" — null when not subscribed (no player entity yet,
   * resyncing, or sector broadcast off). The gateway keeps this in sync
   * with the avatar's position; the transport drops the subscription
   * when the socket closes.
   */
  sectorTopic: string | null;
  /** Interest management: the sectors this session sees (immutable by contract); null = send it a full replace next tick. */
  interestSet?: ReadonlySet<string> | null;
  /** Interest movement memo: anchor (x, z) and safe squared movement threshold where `interestSet` is invariant. */
  interestRefX?: number;
  interestRefZ?: number;
  interestSafeMoveSq?: number;
  interestEnterM?: number;
  interestLeaveM?: number;
  /** PR2 rings: the tick each seen sector last brought this session up to date (absent with no rings). */
  sectorSent?: Map<string, number>;
  /** IM6: an admin's "show everything" (editor play debugger): every occupied sector. */
  interestAll?: boolean;
  /** IM8: a read-only observer from a neighbour region's border, anchored where its player stands. */
  observer?: { x: number; z: number; home: { x0: number; z0: number; x1: number; z1: number } };
  /** IM8: the neighbours this session was sent a border ticket for, by region id -> ticket expiry (s). */
  borders?: Map<string, number>;
  /** IM5: pinned wire ids sent through the pinned entry last tick (out of the interest sectors). */
  pinnedOut?: Set<bigint>;
  /** IM5: the wire ids whose name this session has been sent (a name goes out once, when the entity is first in view). */
  namedSent?: Set<bigint>;
  /** Shared fan-out (MMO_FANOUT_SHARE=publish): the publish topic of the equivalence group this session is subscribed to. */
  fanTopic?: string | null;
  /** Set while the client's socket backlog is over the soft limit: no deltas go out, and a replace baseline follows when it drains. */
  slowHold?: boolean;
  /** When the current hold began (ms on the gateway clock), for the hold timeout. */
  slowSinceMs?: number;
  /** IM5: the ground item wire ids whose drop row this session has been sent (a drop goes out once, when it is first in view). */
  droppedSent?: Set<bigint>;
  /** IM5: foes this session hit or was hit by, pinned until the tick given. */
  combatPins?: Map<bigint, number>;
}

/** Upper bound on queued per-tick deltas before a snapshot resync. */
export const MAX_QUEUED_DELTAS = 300; // 10 s at 30 Hz

/**
 * Invalidate a session's cached interest set and safe-movement memo without mutating any shared Set.
 */
export function invalidateSessionInterest(s: ClientSession): void {
  s.interestSet = null;
  s.interestRefX = NaN;
  s.interestRefZ = NaN;
  s.interestSafeMoveSq = 0;
  s.interestEnterM = undefined;
  s.interestLeaveM = undefined;
}
