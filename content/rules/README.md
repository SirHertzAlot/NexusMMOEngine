# Game rules

Our game's rules, as data. The engine reads every file here at boot
(`MMO_RULES` points elsewhere), fills whatever a file leaves out from the
engine's neutral defaults, checks everything, and **refuses to start** on
a bad file, naming each problem by file and field:

```
[server] invalid rules:
  skills.json: decay: Unrecognized key: "ratePerWeak"
  body.json: parts[1].parent: no part "neck"
```

| File | What it sets |
|---|---|
| `skills.json` | Skills and their families, related skills, how fast skills rise (challenge, slower at the top, anti-farming), item familiarity, and deterioration |
| `disciplines.json` | Named paths a character earns by skill levels, and the techniques they unlock |
| `combat.json` | Techniques (which item property they read, the damage they do, their skill), and the damage, power and precision formulas' coefficients, and the guard's contest (`defence`, with the margin a parry needs to disarm) |
| `body.json` | The body's parts (a tree: losing one loses everything below it), their share of health, hit multipliers, what happens at 0, which part holds each hand, when blows harm, maim or dismember, bleeding and clotting, healing, what injuries cost (`penalties`), fall damage, and Medicine (`treatment`: how long bandaging, closing a stump and setting a maimed part take and how often they work) |
| `death.json` | Respawn delay and place, what carries over, whether deaths are recorded |
| `appearance.json` | Which appearance slot draws which body part (hidden when that part is lost) |
| `items.json` | Each item base's physics (mass, reach, edge, point, hardness, balance, durability), the hand it is held in, the technique a plain attack uses, and the models it can show as; how much a composed item's power adds; fists |
| `needs.json` | Hunger and thirst: each meter's size, how fast it drains per minute, the health lost per second once it is empty, and how much faster both drain while running or swimming |
| `spells.json` | Spells (the mana they cost, cast time, cooldown, who they can target and how far, what they do), and the mana pool and regeneration used when `stats.json` binds no `maxMana` / `manaRegen` stat |
| `gathering.json` | Gathering from tree stands, ore veins and fishing spots: how far from a node's edge a player reaches, one gather per how many seconds, the most of one material a pouch holds, and how hard a gather trains its skill per material tier, how often worked-out nodes are checked for regrowth and how long one regrow hour lasts (each node's material, stock and regrow hours are its scene's `ResourceNode` component). Hot-reloads into a running server |
| `movement.json` | How characters move: walk, swim and fly speeds (creature and bot speeds are shares of the walk), jump speed and gravity, breath and drowning, the flight ceiling, and the stamina that dodging, attacking, jumping, swimming and running cost, with the regen delay and fallback regen, and how server-run bots stroll and spar (pace, stuck check, sparring range). Hot-reloads into a running server |
| `social.json` | Parties, guilds, chat and character slots: party size, invite and offline timeouts; guild size, invite timeout, message-of-the-day length and officer log length; say range, chat line length (up to 500), block list size and per-channel chat cooldowns; characters per account. Hot-reloads into a running server |
| `stats.json` | The five attributes (strength, agility, vitality, intellect, willpower) and the twelve stats computed from them (health, stamina, mana, regeneration, speed, power, spell power, armour, resilience) |
| `creatures.json` | Each creature kind: health, aggro and leash radius, respawn, pack size, weapons, chase speed, attack rate, and the loot table it drops |
| `ingress.json` | Input limits: the largest client message, the intent and pickup token buckets, and how many violations in a window disconnect a client |
| `interest.json` | Interest management: the distance a sector enters and leaves a client's view, the far-visible distance, how often sectors send by distance (`rings`), and the transform noise floor |
| `presence.json` | The presence service (PR1): when objects nobody can see sleep and wake (margins, hysteresis, stillness delay), the awake budget, the never-evict distance, whether bots wake objects, and a dormant creature's walk legs. Each number's reason is in its schema comment (`PresenceSchema`) |
| `loot.json` | Items on the ground and in bags: how long a drop belongs to whoever earned it, when it disappears, pickup range, bag size, the most items on the ground at once |
| `civic.json` | Civic logistics: the restoration sites a region has (where they stand, their stages and what each stage costs, traffic wear and the damage threshold, the detour a closed one forces, the daily contribution cap), the ore veins (material, stock, which traits they can carry, their respawn anchors), the settlement foundries (what activates one, how long a specialization lasts, depletion and maturity, reforge and repair-kit costs), the vein traits themselves (what each does to an item's power, durability, stamina and armour penetration), and the surveying and escrow contract limits. **A missing file means no sites, no veins and no foundries** — the civic module runs with nothing to survey or restore. This is the one file in this folder the engine does not own: its schema and loader are `@mmo-engine/kit-logistics`' (`ES6e`), and `loadRules` passes over it by name |

The schemas, with every field's meaning and default, are in
`packages/rules/src/schemas.ts` (and `civic.json`'s in
`packages/kit-logistics/src/civic-rules.ts`); the reasoning is in
`docs/MASTERY-AND-COMBAT.md`. What data can't say, a game writes as a
hook (`computeDamage`, `resolveLanding`, `skillGain`, `onInjury`,
`onDeath`, `onRespawn`): see `createHooks` in `packages/rules`.

A missing file is the engine default; an empty folder is a neutral game
(one-part body, no skills, no decay, no civic infrastructure).

## Hooks: the rules you write in code

Eight decisions are code rather than data, because a formula is a poor
fit for a JSON file: `computeDamage`, `resolveLanding`, `resolveDefence`,
`resolveTreatment`, `skillGain`, `onInjury`, `onDeath` and `onRespawn`.
The engine ships a default for each, computed from the files above.

A game replaces the ones it wants by putting a `hooks.mjs` in this
folder (`MMO_RULES_HOOKS` names one elsewhere, `MMO_RULES_HOOKS=0`
ignores it). Each replacement is handed the engine's own version, so it
can wrap it:

```js
export default {
  computeDamage: (input, base) => {
    const hit = base(input);
    return input.part === "head" ? { ...hit, amount: hit.amount * 1.25 } : hit;
  },
};
```

Export a function instead and it is handed the loaded rules, and re-runs
on every hot reload. [`hooks.example.mjs`](hooks.example.mjs) is a
working copy of both forms, and
[`packages/rules/src/hooks.ts`](../../packages/rules/src/hooks.ts) is
what each hook is handed and must return.

A hooks file that names a hook that does not exist stops the boot, with
the eight listed. Nothing here limits what a game may do with its own
copy of the engine: hooks are the path that survives an engine upgrade,
not a boundary.
