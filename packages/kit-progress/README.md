# `@mmo-engine/kit-progress`

The progression this engine ships. Three systems:

- **`MasterySystem`** — skills that grow by use at a difficulty and fade by
  neglect, never below a floor of their peak; familiarity with a particular
  target; and the disciplines a character favours. It answers the gateway's
  `mastery` port, so the engine reaches it by name rather than by class.
- **`NeedsSystem`** — hunger and thirst, draining faster under exertion,
  hurting when empty.
- **`SkillIndex` / `SkillSheet`** — the storage behind them, and
  `skillRowsOf`, which reads back rows the host carried without looking
  inside them.

## What stayed in the engine, and why

`StatBook` is a field of `SimWorld`, and `StatsSystem` copies what the engine
already keeps (health, position, the meters) into components for the wire. A
game that replaces this kit still has both. `PlayTelemetry` is the gateway's
own counters.

## Replacing it

Nothing in `@mmo-engine/engine-core` imports this package. The gateway asks
for a `mastery` port — thirteen questions, two of which are the wire messages
themselves, because what a skill looks like to a player is a game's answer —
and `server.ts` asks the service registry for a `MasteryService`. A
replacement declares `readonly [PORTS] = ["mastery"]`, answers those
thirteen, and registers as `mastery` in the registry. Delete this package and
the engine still builds; `modules/character/` and `modules/creatures/` are
what name it.

Its own saved rows are its business: `save`, `load` and `recall` hand the host
`unknown`, and the host moves them to the character store and the world
record without reading inside.
