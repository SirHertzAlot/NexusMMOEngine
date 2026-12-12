/**
 * GuildFrame (S4): the player's guild. Name and tag, MOTD, roster with rank
 * and presence, and a pending invite to accept. Data is the server's
 * GuildState, pushed on every change, including the rank ladder itself —
 * this frame knows no rank by name (ES8a). Rank actions follow the server's
 * rules (act on ranks below your own; only the top rank hands it over); the
 * server stays the judge and refuses the rest.
 */

import { useEffect, useRef } from "react";
import type { GuildRank, GuildState } from "@mmo-engine/protocol";
import { t, tName } from "../i18n.js";

/** The server lapses an invite after 60 s and does not tell the invitee. */
export const GUILD_INVITE_SHOWN_MS = 60_000;

/**
 * The ladder comes from the server (`GuildState.ranks`, lowest first, ES8a):
 * this file names no rank, because which ranks exist is the running game's
 * answer and a game with `knight` and `squire` renders through the same
 * code. A rank the ladder does not list sits below everything, which is what
 * an old roster row from another game's ranks looks like.
 */
export const rankLevel = (ladder: readonly GuildRank[], r: GuildRank | null): number =>
  r === null ? -1 : ladder.indexOf(r);

/** One step up or down from `r` that `actor` may grant, or null. */
export function nextRank(ladder: readonly GuildRank[], r: GuildRank, dir: 1 | -1, actor: GuildRank | null): GuildRank | null {
  const to = ladder[rankLevel(ladder, r) + dir];
  if (to === undefined || actor === null) return null;
  const actorLevel = rankLevel(ladder, actor);
  // The top rank is the one in charge, so handing it over takes holding it.
  if (rankLevel(ladder, to) === ladder.length - 1) return actorLevel === ladder.length - 1 ? to : null;
  return rankLevel(ladder, to) < actorLevel ? to : null;
}

/**
 * Whether to offer this player the kick button. The client cannot know a
 * game's rules — ours lets the top two ranks kick — so this is a hint and
 * the server is still the judge: it refuses a kick it does not allow and
 * says why.
 */
const mayKick = (ladder: readonly GuildRank[], level: number): boolean => level >= ladder.length - 2;

export interface GuildFrameProps {
  guild: GuildState | null;
  self: string | null;
  onAccept(): void;
  onLeave(): void;
  onKick(name: string): void;
  onRank(name: string, rank: GuildRank): void;
  onInviteExpired(): void;
}

export function GuildFrame({ guild, self, onAccept, onLeave, onKick, onRank, onInviteExpired }: GuildFrameProps): React.ReactElement | null {
  const invite = guild?.invite;
  const expired = useRef(onInviteExpired);
  expired.current = onInviteExpired;
  useEffect(() => {
    if (!invite) return;
    const timer = setTimeout(() => expired.current(), GUILD_INVITE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [invite?.from, invite?.guild]);
  const inGuild = !!guild && guild.name !== "";
  if (!invite && !inGuild) return null;
  const mine = guild?.rank ?? null;
  const ladder = guild?.ranks ?? [];
  const myLevel = rankLevel(ladder, mine);
  return (
    <div className="absolute right-4 top-24 z-10 w-56 space-y-2 text-sm">
      {invite && (
        <div role="alert" className="rounded-lg border bg-card/90 p-2 text-card-foreground shadow-sm">
          <div className="break-words">
            <b>{invite.from}</b> {t("guild.invitesYouTo")} <b>{invite.guild}</b>
          </div>
          <button type="button" className="mt-1 text-xs underline" onClick={onAccept}>
            {t("guild.accept")}
          </button>
        </div>
      )}
      {inGuild && guild && (
        <div className="rounded-lg border bg-card/90 p-2 text-card-foreground shadow-sm" aria-label={t("guild.title")}>
          <div className="truncate font-semibold">
            {guild.name} <span className="text-muted-foreground">&lt;{guild.tag}&gt;</span>
          </div>
          {guild.motd && <div className="mb-1 break-words text-xs text-muted-foreground">{guild.motd}</div>}
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {guild.members.map((m) => {
              const up = nextRank(ladder, m.rank, 1, mine);
              const down = nextRank(ladder, m.rank, -1, mine);
              const canAct = m.name !== self && rankLevel(ladder, m.rank) < myLevel;
              return (
                <li key={m.name} className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${m.online ? "bg-emerald-400" : "bg-muted-foreground/50"}`}
                    title={m.online ? t("presence.online") : t("presence.offline")}
                  />
                  <span className={`truncate ${m.online ? "" : "text-muted-foreground"}`}>{m.name}</span>
                  <span className="text-xs text-muted-foreground" title={tName("rank", m.rank)}>
                    {rankLevel(ladder, m.rank) === ladder.length - 1 ? "★" : rankLevel(ladder, m.rank) === ladder.length - 2 ? "◆" : ""}
                  </span>
                  {canAct && (
                    <span className="ml-auto flex gap-1">
                      {up && (
                        <button type="button" className="text-xs underline" onClick={() => onRank(m.name, up)} title={t("guild.makeRank", { rank: tName("rank", up) })}>
                          {t("guild.up")}
                        </button>
                      )}
                      {down && (
                        <button type="button" className="text-xs underline" onClick={() => onRank(m.name, down)} title={t("guild.makeRank", { rank: tName("rank", down) })}>
                          {t("guild.down")}
                        </button>
                      )}
                      {mayKick(ladder, myLevel) && (
                        <button type="button" className="text-xs underline" onClick={() => onKick(m.name)} title={t("guild.kickTitle")}>
                          {t("guild.kick")}
                        </button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" className="mt-1.5 text-xs underline" onClick={onLeave}>
            {t("guild.leave")}
          </button>
        </div>
      )}
    </div>
  );
}
