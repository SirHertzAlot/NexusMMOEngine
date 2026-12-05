/**
 * Friend vocabulary: the wire schema for adding or dropping a friend, and
 * what the gateway replies.
 *
 * The list itself left at `ES5v`: `FriendBook`, the hundred-friend limit,
 * `FriendStore` and the SQLite store are `@mmo-engine/kit-social` now, and
 * the gateway reaches whatever implements `FriendBookApi`
 * (`net/social.ts`). The store a list is kept in, `SocialStore`, stays on
 * this side — the chat rules' block lists live in the same file, and
 * blocking is the gateway's own rather than a game's.
 */
import { z } from "zod";

export const FriendSchema = z
  .object({ kind: z.literal("friend"), name: z.string().trim().min(1).max(32), on: z.boolean() })
  .strict();

/**
 * What adding a friend did. `"off"` is `ES5u`'s: a server with no social
 * module has no friend lists, and the gateway tells the player so rather
 * than pretending the list is full.
 */
export type FriendResult = "ok" | "self" | "full" | "exists" | "off";
