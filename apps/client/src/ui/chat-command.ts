/** Chat-box slash commands (U6/U7): party ops, `/p`, `/w`, `/r`. Pure, so the box and tests share it. */

import { GUILD_RANK_WIRE_MAX } from "@mmo-engine/protocol";
import type { ChatBroadcast, ChatChannel, GuildMessage, GuildRank, PartyMessage } from "@mmo-engine/protocol";
import { t } from "../i18n.js";

export type ChatCommand =
  | { kind: "say"; text: string }
  | { kind: "chat"; channel: ChatChannel; text: string; to?: string }
  | { kind: "party"; op: PartyMessage["op"]; name?: string }
  | { kind: "guild"; op: GuildMessage["op"]; name?: string; tag?: string; rank?: GuildRank; text?: string }
  | { kind: "friend"; name: string; on: boolean }
  | { kind: "block"; name: string; on: boolean }
  | { kind: "error"; text: string };

/**
 * Which ranks exist is the running game's answer (ES8a), and this parser is
 * pure, so it checks the shape the wire affords and nothing else: the server's
 * social kit refuses a rank it does not know and the refusal is shown as
 * sent. Same bargain as the console's `set` (ES5q).
 */
const looksLikeRank = (r: string): boolean => r.length > 0 && r.length <= GUILD_RANK_WIRE_MAX;

/** Guild ops (S4): `/gcreate name tag` (the last word is the tag), `/ginvite`, `/gkick`, `/grank name rank`, `/gmotd`, `/gaccept`, `/gleave`. */
function parseGuildOp(op: string, words: string[], arg: string): ChatCommand | null {
  switch (op) {
    case "gcreate": {
      const tag = words.length >= 2 ? words[words.length - 1] : undefined;
      const name = words.slice(0, -1).join(" ");
      return tag && name ? { kind: "guild", op: "create", name, tag } : { kind: "error", text: t("chat.error.gcreate") };
    }
    case "ginvite":
    case "gkick":
      return arg ? { kind: "guild", op: op === "ginvite" ? "invite" : "kick", name: arg } : { kind: "error", text: t("chat.error.needsName", { op }) };
    case "grank": {
      // As typed: spelling a rank is the server kit's business, not ours.
      const [name, rank] = words;
      return name && rank && looksLikeRank(rank)
        ? { kind: "guild", op: "setRank", name, rank }
        : { kind: "error", text: t("chat.error.grank") };
    }
    case "gmotd":
      return { kind: "guild", op: "motd", text: arg };
    case "gaccept":
      return { kind: "guild", op: "accept" };
    case "gleave":
      return { kind: "guild", op: "leave" };
    default:
      return null;
  }
}

const NAMED_OPS = new Set(["invite", "kick", "promote"]);
const PLAIN_OPS = new Set(["accept", "leave"]);

/**
 * Who `/r` answers after `line` arrives: the sender of a whisper to `self`, or
 * `prev` for anything else (our own echoes, other channels, system notices).
 */
export function replyTarget(prev: string | null, line: ChatBroadcast, self: string | null): string | null {
  if (line.channel !== "whisper") return prev;
  if (self !== null && line.from.toLowerCase() === self.toLowerCase()) return prev;
  return line.from;
}

/**
 * Parses one submitted line; `channel` is the tab it was typed in and
 * `replyTo` the last character who whispered us (for `/r`).
 */
export function parseChatCommand(line: string, channel: ChatChannel, replyTo: string | null = null): ChatCommand {
  const text = line.trim();
  if (!text.startsWith("/")) return { kind: "chat", channel, text };
  const [cmd = "", ...rest] = text.slice(1).split(/\s+/);
  const arg = rest.join(" ");
  const op = cmd.toLowerCase();
  if (NAMED_OPS.has(op)) {
    return arg ? { kind: "party", op: op as PartyMessage["op"], name: arg } : { kind: "error", text: t("chat.error.needsName", { op }) };
  }
  if (PLAIN_OPS.has(op)) return { kind: "party", op: op as PartyMessage["op"] };
  if (op === "friend" || op === "unfriend") {
    return arg ? { kind: "friend", name: arg, on: op === "friend" } : { kind: "error", text: t("chat.error.needsName", { op }) };
  }
  if (op === "block" || op === "unblock") {
    return arg ? { kind: "block", name: arg, on: op === "block" } : { kind: "error", text: t("chat.error.needsName", { op }) };
  }
  const guild = parseGuildOp(op, rest, arg);
  if (guild) return guild;
  if (op === "g" || op === "guild") return arg ? { kind: "chat", channel: "guild", text: arg } : { kind: "error", text: t("chat.error.needsMessage", { op: "g" }) };
  if (op === "p" || op === "party") return arg ? { kind: "chat", channel: "party", text: arg } : { kind: "error", text: t("chat.error.needsMessage", { op: "p" }) };
  if (op === "w" || op === "whisper") {
    const [to = "", ...msg] = rest;
    return to && msg.length ? { kind: "chat", channel: "whisper", text: msg.join(" "), to } : { kind: "error", text: t("chat.error.whisper") };
  }
  if (op === "r" || op === "reply") {
    if (replyTo === null) return { kind: "error", text: t("chat.error.noReply") };
    return arg ? { kind: "chat", channel: "whisper", text: arg, to: replyTo } : { kind: "error", text: t("chat.error.needsMessage", { op: "r" }) };
  }
  return { kind: "error", text: t("chat.error.unknown", { cmd }) };
}
