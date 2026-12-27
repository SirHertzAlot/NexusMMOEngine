# Network LOD: distance rings, adaptive client delay, noise floor (PR2)

Approved 2026-12-27. Piece 2 of the presence work (`docs/superpowers/specs/2026-12-23-presence-service-design.md`).

## Why

The user: LOD should update far things much less often, because update cost grows with every
entity and player, and otherwise performance drowns in noise. Measured on main after PF9
(2026-12-27, 100 walking players + 100 bots): about 175 transform rows per tick; 18 % moved
under 1 mm, 72 % moved 5 cm or more (real walking). PF9 already removed most of the noise, so
the bigger lever is distance: real movement far from a player still goes at 30 Hz.

## Goals

1. **Distance rings** replace the single `outerEvery`. `interest.json` gets
   `rings: [{ beyondM, every }]`. Defaults (approved): 0-32 m every tick, 32-64 m every 2,
   64-96 m every 4, 96 m to the interest edge every 8 (about 4 Hz). Distance is from the
   player to the nearest edge of the 64 m sector (`sectorDistance`), so rings are coarse.
   `every` is at most `RATE_HISTORY` (8). `outerEvery` stays as a shorthand for one ring at
   `enterM`; `rings` wins when both are given.
2. **No change is lost between rings.** Each session remembers, per sector, the tick it was last
   brought up to date. A due sector gets the merged delta of every tick since then
   (`rateDelta(sector, tick - lastSent)`), so moving from a slow ring to a fast one, or
   skipping ticks under the send-rate cap, never drops a change. A gap longer than
   `RATE_HISTORY` sends the sector Full. A sector is due on its ring's aligned tick
   (`tick % every === 0`, so sessions share the encoded bytes) or once its gap reaches
   `every`. This replaces the cap's separate catch-up path.
3. **Adaptive client delay.** The client draws other bodies `0.15 s` behind and never
   extrapolates; an every-8 body (0.27 s apart) would stall and jump. Each body's delay is
   1.25x its recent update gap, at least 0.15 s, at most 0.35 s. Gaps over 10 ticks (a body
   at rest) are ignored. The delay eases toward its target, never stepping.
4. **Noise floor.** A transform's position change under `noiseFloorM` (default 0.001 m on
   every axis) and rotation change under `noiseFloorQuat` (default 0.001 per quaternion
   component, about 0.1 degrees) is not a change. The baseline keeps the last *sent*
   value, so slow drift goes out once it passes the floor. A position-only row advances only
   the position baseline, so a slow turn is not absorbed. Scale compares exactly.
5. **Measured.** A/B at 100 players + 100 bots: bytes sent per player per second, rows per
   tick, server CPU. A GIF of far bodies moving smoothly in the client. The counts (rows
   suppressed by the floor, sector sends per ring) are in the gateway's stats for the editor.

## Non-goals

- Server-announced per-body rates (a protocol change). The client infers rates from gaps.
- Velocity, health and other rows: the floor applies to transforms only.
- Dormant simulation (piece 3).

## Approaches considered

- **Rings on the existing per-sector merged deltas (chosen):** reuses IM7's `rateDelta`; cost
  is per sector, not per player; coarse at sector scale.
- **Per-entity rates in each session's delta:** finer, but every session encodes its own rows,
  which is the per-player cost the shared sector frames exist to avoid.
- **Server tells the client each body's rate:** exact client delay, but a protocol change; the
  client already sees the gaps.

## Left to the builder

Names, where the per-session last-sent map lives, how the client measures gaps.
