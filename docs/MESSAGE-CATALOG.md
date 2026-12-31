# Message catalog

Mirrors Phase 1 plan §2. Envelope for every message: `[u8 type][payload]`.
Control plane = JSON (debuggable); data plane = FlatBuffers (hot path).
u64 ids travel as JSON strings (JS number precision).

**Protocol version: 32** (v32 adds `ItemView.count` / `maxStack`, item actions `split` and `combine` for stackable grid items (CF6), and `WelcomeMessage.damageStages` for data-driven breakable thresholds (DE1); v31 adds grid bags: the item action `move`, `InventoryMessage.grid` and `ItemView.at`; v26 adds 0x25 `DeltaSet`, interest management: per-tick deltas arrive as sector entries; v27 adds 0x26 `border`, the cross-region view at borders; v28 adds 0x27 `interact` and world chests; v29 adds `Delta.positions`, position-only transform rows; v30 adds 0x28 `fx`, transient FX presentation. The history up to v25 follows.) Source of truth: `PROTOCOL_VERSION` in `packages/protocol/src/types.ts`. Earlier history: **v25** (v2's real auth; v3 adds 0x0a editor debug queries; v4 adds 0x0b in-client registration; v5 adds characters: 0x0c–0x0e, hello/register `characters`, error 4005, and the Appearance component; v6 adds combat: the Action component and the Attack/Block/Dodge intent buttons; v7 adds stats 0x0f; v8 adds the admin console 0x10; v9 adds region chat 0x11; v10 adds C3 identity: the CharacterRef block and 0x12 names; v11 adds items: 0x13 item actions, 0x14 inventory, 0x15 drops; v12 adds 0x16 hit; v13 adds 0x17 life; v14 adds party ops and party state on 0x11; v15 adds guild ops, guild state and the guild chat channel on 0x11, and the guild tag on 0x12 names; v16 adds friend ops and the friends list with presence on 0x11; v17 adds 0x18 body, the part a blow lands on in 0x16 hit and the cause of death in 0x17 life; v18 adds 0x19 stance; v19 adds 0x1a treat; v20 adds 0x1b skills and `disarmed` on 0x16 hit; v21 adds 0x1c magic; v22 adds M5 combat abilities: 0x1d ability, 0x1e telegraph, 0x1f status, 0x20 duel; v23 adds EC1 economy: 0x21 trade and wallet; v24 adds chunk-streaming tile fetch: 0x22 tile request, 0x23 tile response; v25 adds gathering: 0x24 gather, resources and pouch).

| Type | Name | Dir | Encoding | Fields | Purpose / frequency |
|------|------|-----|----------|--------|---------------------|
| 0x01 | `hello` | C→S | JSON | credentials: `{protocol: 6, client: string, username: string, password: string, want_snapshot: bool, characters?: bool}` · token: `{protocol: 6, client: string, token: "64 hex", want_snapshot: bool, characters?: bool}` · migration: `{protocol: 6, client: string, migration: "mig-…", ticket: "64 hex", want_snapshot: bool}` — exactly one variant | Authentication. Once per connection. `characters: true`: choose a character before entering the world (answered with `account`, see [Characters](#characters-protocol-v5)). |
| 0x02 | `welcome` | S→C | JSON | `{protocol: 6, player_entity: "u64", server_tick: u64, tick_hz: 30, snapshot_every: 300, session_token: "64 hex", world?: {name, chunkWorldSize, bounds, map, seaLevel?}, character?: {id, name}, day?: {seconds, offset}, weather?: string, damageStages?: Record<string, number[]>}` — `character` when the player entered as one; — `world` for baked worlds: the chunk range and a coarse (16 m) map of the whole world, base64 layers: `heights` (u16 over min/maxHeight), `biome` + `biomes` ids, `river`, and `water` (u16 surface of the sea and lakes, 0xffff dry; optional) · `day` — the world's day clock (optional; absent = no day cycle) · `damageStages` — custom breakable wear thresholds keyed by `assetHash` or `assetHash:maxHealth` (optional, DE1) | Assigns identity, syncs clock/cadence params, issues the session token; the world map draws the far horizon, ground colours and water; the day clock gives every client the same time of day (`timeOfDayAt(day, tick, tick_hz)` = `offset + tick / tick_hz / seconds`, wrapped to 0..1, 0 = midnight). Once per connection. |
| 0x03 | `snapshot` | S→C | FlatBuffers `Snapshot` | tick, SoA component blocks (Transform, Velocity, PlayerIntent, Chunk, Health, Stamina, BodyConfig, AssetRef, Locomotion, Appearance, Action), spawned[], despawned[] | Baseline state. On connect + every 300 ticks. |
| 0x04 | `delta` | S→C | FlatBuffers `Delta` | tick, base_tick, changed component blocks only, spawned[], despawned[] | Per-tick state-change events (EDA: state out as events). 30 Hz. |
| 0x05 | `intent` | C→S | FlatBuffers `IntentMessage` | `{client_tick: u64, entity: u64, intent: PlayerIntent}` | Player input events into the sim (EDA: intents in as events). ≤ 1 per tick per client. |
| 0x06 | `ping` | C↔S | JSON | `{t: client_ms}` | Heartbeat + RTT. Every 5 s. |
| 0x07 | `pong` | C↔S | JSON | `{t: client_ms}` | Heartbeat reply. |
| 0x08 | `error` | S→C | JSON | `{code: int, message: string}` | Protocol/auth/server errors. Codes: 4001 bad-protocol, 4002 auth-failed, 4003 malformed, 4004 server-error, 4005 refused (a well-formed request the server declines — a taken character name, a refused look; the connection stays open). As needed. |
| 0x09 | `bye` | either | JSON | `{reason: string, redirect?: {endpoint: string, migration: "mig-…", ticket: "64 hex"}}` | Graceful disconnect notice. From the server, `redirect` hands the player to another region (see [Region hand-off](#authentication-slice-14)). |
| 0x0a | `debug` | C→S / S→C | JSON | query: `{kind:"debug", query:"waypoints", entity:"u64"}` or `{kind:"debug", query:"tiles"}` · response: `{kind:"debug", query:"waypoints", entity, status:"active"\|"idle"\|"failed"\|"unknown", waypoints:[[x,y,z]…]}` or `{kind:"debug", query:"tiles", tiles:[[x0,z0,x1,z1]…]}` · `{kind:"debug", query:"colliders", x, z, radius}` → `{kind:"debug", query:"colliders", total, colliders:[{id, shape:0 box\|1 sphere\|2 capsule, motion, x,y,z, hx,hy,hz, r, yaw, asset}…]}` (static boxes/spheres and kinematic capsules within `radius` m of (x, z), at most 4000) | **Editor-only, read-only.** Live answers the delta stream doesn't carry (path waypoints live server-side; navmesh tile bounds). Requires a welcomed session; malformed/unknown → 4003. Never touches sim state. |
| 0x0b | `register` | C→S | JSON | `{protocol: 6, client: string, username: string, password: string, characters?: bool}` — username 3–32 chars `[A-Za-z0-9_-]`, password 8–128 chars | **In-client account creation.** Creates the account (argon2id-hashed, never stored/logged in plaintext), mints a session, then joins exactly like a credentials hello: `welcome` + snapshot. Once per connection. Failures: 4002 username-taken / registration-disabled / too-many-attempts, 4003 malformed, 4001 protocol mismatch. Registration attempts share the per-IP auth budget with logins. Disable server-side with `MMO_ALLOW_REGISTER=0` (do this before any public deployment). |
| 0x0c | `account` | S→C | JSON | `{session_token: "64 hex", characters: [{id: int, name: string, look: Look}], max_characters: int, created?: int}` | The account's characters, after a hello/register with `characters: true` and after each `create_character` (`created` = the new one's id). |
| 0x0d | `create_character` | C→S | JSON | `{name: string, look: Look}` — name 3–16 chars `[A-Za-z'-]`, starting with a letter | Creates a character while choosing (answered with `account`). Refusals are 4005 (name taken, account full, look refused); a bad shape is 4003. |
| 0x0e | `enter_world` | C→S | JSON | `{character: int}` | Enters the world as one of the account's characters: `welcome` + snapshot. Someone else's or an unknown id is 4005. |
| 0x10 | `admin` | C→S / S→C | JSON | command: `{kind:"admin", command: string, args?: unknown}` (`help`, `whoami`, `inspect {entity}`, `set {entity, component, field, value}`, `spawnlist`, `spawn {asset, x?, z?, yaw?}`, `despawn {entity}`, `teleport {x, z}`, `heal`, `injure {part, kind?, amount?}`, `skill {id, value, entity?}` (sets a skill and its peak, M4), `fly {on}`, `items {base?, rank?, source?}`, `give {def? \| base?, rank?}`, `drop {def? \| base?, rank?}`, `loot {count?}`) · result: `{kind:"admin", command, ok: bool, message: string}` | **Admin console (A1).** Welcomed admins only (named in `MMO_ADMINS`, or every account with `MMO_DEV_SERVER=1`); anything else is answered 4003 and logged. Every answered command lands in the server's command log. |
| 0x11 | `chat` | C→S / S→C | JSON | line: `{kind:"chat", channel: "say"\|"yell"\|"emote"\|"party", text: 1–500 chars}` · fanned out: `{kind:"chat", channel, text, from, entity: "u64"}` | **Region chat (S1).** Say/emote reach avatars within 30 m, yell reaches every welcomed session. Per-channel cooldowns (say/emote 2 s, yell 10 s); malformed, filtered, too-frequent, or out-of-world lines are answered 4003. **Parties (S3):** `{kind:"party", op:"invite"\|"kick"\|"promote", name}` · `{kind:"party", op:"accept"\|"leave"}` (C→S); `{kind:"party", members:[{name,leader,online}], invite?:{from}}` (S→C, to every affected member; empty `members` = no party). Party chat reaches members only (500 ms cooldown). Up to 6; invites lapse after 60 s; a member offline 5 min is removed. **Friends (S2b, v16):** C→S `{kind:"friend", name, on}` adds or removes a friend (online characters only, 100 limit); S→C `{kind:"friends", friends:[{name, online}]}` on login and whenever a friend logs in or out (a friend who blocks you shows offline). |
| 0x12 | `names` | S→C | JSON | `{kind:"names", names: [[entity: "u64", name: string, guildTag: string]]}` — one row per character entity the state first shows (guild tags land with guilds, S4; until then `""`) | **Character names (C3).** Sent before the snapshot or delta that first shows each character entity (C3, CHARACTERS-AND-SOCIAL.md §4.4). |
| 0x13 | `item` | C→S | JSON | `{kind:"item", action:"pickup", entity: "u64"}` (a ground item) · `{kind:"item", action:"drop", item: int}` (from the bag, at the player's feet) · `{kind:"item", action:"equip", item: int}` (bag → hand, swapping) · `{kind:"item", action:"unequip", hand:"main"\|"off"}` (hand → bag) · `{kind:"item", action:"move", item: int, to: {x, y, rot}}` (grid placement / auto-combine) · `{kind:"item", action:"combine", item: int, target: int}` · `{kind:"item", action:"split", item: int, count: int}` | **Item actions (M3a, CF6).** In-world sessions only. Answered with the whole bag (0x14). Refusals are 4005 (nothing there, too far, someone else's drop during its ownership time, bag full, not yours, cannot be held, hand empty, a maimed or lost hand, cannot combine/split); a bad shape is 4003. |
| 0x14 | `inventory` | S→C | JSON | `{kind:"inventory", bag: [ItemView \| null], main?: ItemView, off?: ItemView, worn?: Record<string, ItemView \| null>, grid?: {columns, rows, slots}}` — ItemView: `{id, def, name, base, rank, color, hand: "main"\|"off"\|"both"\|"none", slot?, stats: {…}, durability, model, count?, maxStack?, at?: {x, y, rot, w, h}}` | **The player's bag (M3a, CF6),** whole: after joining or re-attaching, and after every change. Slot i is `bag[i]` (null: empty). |
| 0x15 | `drops` | S→C | JSON | `{kind:"drops", drops: [[entity: "u64", name, rank, color]]}` | **Ground items (M3a).** Sent before the snapshot or delta that first shows each ground item, like 0x12 names. A ground item is an entity with a Transform and an AssetRef whose `variant` is `0xffff` (`GROUND_ITEM_VARIANT`). |
| 0x16 | `hit` | S→C | JSON | `{kind:"hit", tick, source, target, outcome:"hit"\|"blocked"\|"dodged", amount, health, max, part?, state?, lost?, disarmed?}` | **Damage (M2a).** `disarmed: true` (M4): a parry by a defender who knows the `disarm` technique (a discipline) and out-skills the attacker by `combat.json` `defence.disarmMargin` took the attacker's weapon; it falls at the attacker's feet. One per blow the server resolves on an attack move's hit frame; `blocked` is a guard that stopped it (amount 0 with skills: a contest of the defender's Blocking or Parrying against the attacker's technique, M3), a guard that lost the contest shows as a softened `hit`; `source`/`target` are wire ids. With body parts (M2): `part` the body part it landed on, `state` that part's state after it (`healthy`/`harmed`/`maimed`/`dismembered`), `lost` the parts a severing cut took (the part and everything below it). Sent to every welcomed session (not range-filtered yet). |
| 0x17 | `life` | S→C | JSON | `{kind:"life", tick, target, state:"dead"\|"alive", killer?, respawnAt?, cause?: "part"\|"bleeding"\|"other", part?}` | **Death and respawn (M2b).** `cause` (M2): a vital part (`part` names it), blood loss, or anything else. `dead` carries the killer's wire id (if known) and `respawnAt`, the tick the body rises (0 = never). `alive` is sent on respawn; players come back at the spawn point, bots where they fell. Sent to every welcomed session. |
| 0x18 | `body` | S→C | JSON | `{kind:"body", entity, parts:[{id, name, hp, state, bleeding}], blood, bloodMax}` | **The player's own body (M2),** part by part in `body.json` order: `hp` is the share of the part's own health left (0..1), `state` `healthy`/`harmed`/`maimed`/`dismembered`, `bleeding` an open wound. On joining or re-attaching, then when it changes (checked 5 times a second; hp to a hundredth, blood to a tenth). Owner only. |
| 0x19 | `stance` | C→S | JSON | `{kind:"stance", technique?: string \| null, aim?: string \| null}` | **How the player strikes (M3):** the technique of their blows (`combat.json`: `cut`, `thrust`, `bludgeon`; any item can be swung any way, at its own fit for it) and the body part aimed at (precision decides whether it lands there). A field left out is unchanged; null goes back to the default (the held item's technique, the body's root). In-world sessions only; shares the pickup rate limit. Unknown technique or part: 4005; a bad shape: 4003. The client sends it on R (next technique) and T (next aim). |
| 0x1a | `treat` / `treatment` | C→S / S→C | JSON | C→S `{kind:"treat", target?: string, part?: string, stop?: boolean}`; S→C `{kind:"treatment", healer, patient, part, treatment: "bandage" \| "stump" \| "set", state: "started" \| "done" \| "failed" \| "stopped", seconds?}` | **Medicine (M4):** treat a body part of yourself (no `target`) or of a character within `body.json` `treatment.reach`. No `part` picks the most urgent: a stump, then the worst bleeding, then a maimed part. Bandaging stops a wound, `stump` closes a lost part's stump, `set` turns a maimed part back to harmed so it heals. It takes the rules' time (shorter with Medicine) and holds while the healer stands still, stays out of a fight and in reach; at the end it works or fails (the `resolveTreatment` hook), and the healer's Medicine trains either way. `stop: true` stops it. The healer and the patient get every `treatment` event. In-world sessions only; shares the pickup rate limit. Nothing to treat, too far, no usable hand, unknown part: 4005; a bad shape: 4003. The client sends it on H (treat your own worst wound). |
| 0x1b | `skills` | S→C | JSON | `{kind:"skills", max, skills: {id, name, value, peak}[], familiarity: {family, value}[], disciplines: {id, name, active, unlocks}[]}` | **The player's mastery (M4):** every skill (0..`max`, to a tenth, and the highest it has been), familiarity (0..1) with each item family used (the item's base: `sword`, `axe`; `fist` bare-handed), and the disciplines earned (`disciplines.json`: every required skill has reached its level). `active`: the skills are at those levels now, so what it `unlocks` can be used; a discipline whose skills decayed stays as a title. Sent on joining and re-attaching, then when a value changes (checked once a second). The client announces a newly earned discipline. |
| 0x1c | `cast` / `mana` / `spell` | C→S / S→C | JSON | C→S `{kind:"cast", spell?: string, target?: string, stop?: boolean}` (a spell, or `stop`); S→C `{kind:"mana", current, max}` and `{kind:"spell", caster, target, spell, state: "started" \| "done" \| "stopped", seconds?, amount?}` | **Mana and spells.** Every character has a mana pool (max: the stat bound to `maxMana`, else `spells.json` `defaultMax`; back at the `manaRegen` stat per second while not casting; full on entering the world, not saved). `cast` starts a `spells.json` spell on yourself (no `target`) or a character within the spell's `reach`; it holds for `castSeconds` while the caster stands still, stays out of a fight and the target alive and in reach, then spends `mana`, takes effect and starts `cooldownSeconds`. A stopped cast costs nothing. Our game's first spell is **Mend** (`heal`: health × the caster's `spellPower`, spread over harmed parts; no bone set, no bleeding stopped). `mana` goes to the owner on joining and when it changes by a whole point; `spell` events go to caster and target. In-world sessions only; shares the pickup rate limit. Unknown spell, too far, cooling down, not enough mana: 4005; a bad shape (no spell and no `stop`): 4003. The admin `heal` also fills the pool. The client casts Mend on yourself on G. |
| 0x1d | `trigger` / `ability` | C→S / S→C | JSON | C→S `{kind:"trigger", id}`; S→C `{kind:"ability", tick, entity, id, state: "casting" \| "queued" \| "fired" \| "interrupted" \| "rejected", reason?}` | **Ability triggers (M5).** The generic trigger layer under every ability: the server's `AbilitySystem` runs the global cooldown, per-ability cooldowns, the one-deep queue (latest press wins) and cast times with interrupts. `trigger` asks to fire `id` now; the outcome drains next tick. Unknown id or cooling down: `rejected` (4005 is not sent — the rejection *is* the answer, so the client's bar can show it). Shares the pickup rate limit. | 
| 0x1e | `telegraph` | S→C | JSON | `{kind:"telegraph", tick, id, source, shape, state: "warned" \| "resolved" \| "cancelled", ticksUntilHit?, hits?: {target, amount}[]}`; `shape` is `{kind:"circle", x, z, r}` \| `{kind:"cone", x, z, yaw, range, halfAngle}` \| `{kind:"rect", x, z, yaw, length, width}` | **Telegraphs (M5).** Server-authoritative danger zones: `warned` goes out when cast (draw the red), `resolved` when the timer runs out (who was hit and how hard — decided on the tick from authoritative positions), `cancelled` when the caster died or was stunned. Broadcast to every welcomed session. | 
| 0x1f | `status` | S→C | JSON | `{kind:"status", tick, entity, id, state: "applied" \| "removed", stacks?}` | **Buffs and debuffs (M5).** The `StatusSystem`'s changes: applied (with stack count), removed (expired, cleansed, or dispelled). Broadcast; the client's status frame filters to the entities it shows. | 
| 0x21 | `trade`, `vendor`, `auction` | C→S / S→C | JSON | C→S `{kind:"trade", action: "open" \| "offer" \| "accept" \| "cancel", target?, id?, gold?, addItem?, removeItem?}` (`open` names the target's wire id; `offer` sets offered gold and/or adds/removes one bag item — any offer change resets both accepts); S→C `{kind:"trade", tick, id, state: "open" \| "offer" \| "accepted" \| "settled" \| "cancelled" \| "expired", a, b, aGold, bGold, aItems, bItems, aAccepted, bAccepted}` (to the pair only) and `{kind:"wallet", tick, balance}` (to the owner only, on every balance change) | **Economy (EC1).** Player-to-player trading: `open` → both place offers (gold, bag items) → both `accept` → atomic settlement (gold moves through the wallet, items bag-to-bag; a failed validation cancels with nothing moved). Either side may `cancel` before settlement; open trades expire after 2 min. One trade per character. Gold is integer coins, no debt; balances persist in SQLite. Vendors: NPC shops with price lists — `list` reads stock, `buy` spends gold for a fresh item, `sell` pays `floor(price × buybackRate)` and destroys the item; both check 4 m reach. Admin `vendor define|stock|attach|detach|spawn|disable|enable|remove|list` builds and manages them (`spawn` plants the NPC at x/z or at your feet and attaches in one step; `stock` takes a def number or an item name; `disable` closes the shop, `remove` deletes the template). Auction house: `{kind:"auction", action:"list", item, startBid, buyout?, durationMs?}` → `{kind:"auction", state:"listed", listing}`; `browse` → `{kind:"auction", state:"browse", listings}`; `bid` (escrows the gold, refunds the outbid) → `{state:"bid", listing}`; `buyout` → `{state:"sold"}`; `cancel` (unbid only) → `{state:"cancelled"}`. Expiry and sales are fanned out to the parties; the house takes 5% of every sale. Shares the pickup rate limit; bad shapes 4003, refusals 4005. | 
| 0x22 | `tile` request | C→S | JSON | `{reqId, keys: ["cx,cz", ...]}` (1..64 keys per request; `reqId` is a client-chosen integer echoed in the response) | **On-demand chunk tiles (chunk streaming).** The client fetches terrain tiles it has not streamed yet instead of waiting for the region snapshot. Requires a welcomed in-world session and a configured chunk source; malformed (empty/oversized key list, non-integer `reqId`) → 4003. Rate-limited to 10 requests/second per session (a second request within 100 ms → 4003). |
| 0x23 | `tile` response | S→C | JSON | `{reqId, tiles: [{cx, cz, heights}]}` where `heights` is base64 little-endian float32, 256 samples, row-major X inner (the TerrainTile wire form) | **Answer to 0x22.** Tiles outside the region's range, malformed keys, or failed generation are omitted (lossy-OK) — the client re-requests what it still needs. |
| 0x24 | `gather` / `resources` / `pouch` | C→S / S→C | JSON | C→S `{kind:"gather", entity: "u64"}`; S→C `{kind:"resources", nodes: [{entity, kind, material, name, tier, skill, stock, max, size: [x, z], regrowAt: unix ms \| null}]}` and `{kind:"pouch", materials: [{material, name, tier, count}], gathered?: {material, name, count}}` (owner only) | **Gathering.** Resource nodes are scene nodes with a `ResourceNode` component (tree stands, ore veins, fishing spots round the towns). `resources` lists every node on joining and re-attaching, then the nodes whose stock changed (gathered from, worked out, grown back). A `gather` within 2.5 m of a node's edge takes one of its stock into the pouch (at most one per 1.2 s, 999 of a material) and trains the node's skill; answered with the whole pouch, naming what was `gathered`. A worked-out node comes back at `regrowAt` (null: never, as ore). Refusals 4005 (nothing there, too far, still gathering, worked out, pouch full); a bad shape 4003. Shares the pickup rate limit. |
| 0x25 | `deltaset` | S→C | binary (little endian) | `u32 tick, u8 flags (bit 0: replace, so the mirror clears first), u16 count`, then per entry `u8 kind (0 delta, 1 full, 2 leave, 3 pinned), u8 sector length, sector (utf8), u32 length, bytes` | **One tick's world state for one client (v26, interest management).** Sector entries carry no PlayerIntent block (PF11): no client draws another entity's intent; the editor asks for one with `inspect {entity, format: "json"}`. A Health row goes out when `round(current)` changes, `current` crosses zero, or `max` changes (display precision), carrying the exact value. The core encodes each sector's `Delta` once and whoever assembles (the edge, or the gateway when there is no edge) copies bytes, so cost per client is copying, not encoding. Delta, full and pinned entries hold a `Delta` payload; leave is empty. Sector `g` is the global entry: entities with no home sector and the tick's true spawn and despawn ids. 30 Hz. Replaces 0x04 for clients under interest management. |
| 0x26 | `border` | S→C / C→S | JSON | S→C from the home region `{kind:"border", region, endpoint, ticket, exp}` (open an observer socket to the neighbour, renewed before `exp`) or `{kind:"border", region, endpoint, leave:true}`; C→S on the observer socket `{kind:"observe", x, z}` (where the player stands) | **Cross-region view at borders (v27, IM8).** Lets a player see across a region boundary through a read-only observer connection to the neighbour, without being handed off. |
| 0x27 | `interact` / `chests` | C→S / S→C | JSON | C→S `{kind:"interact", entity}` (a chest, ground item or resource node, decimal u64), or `{kind:"interact", npc}` (a quest giver) or `{kind:"interact", entrance}` (a dungeon entrance); S→C `{kind:"chests", chests: [{entity, x, z, open, kind?: "door"\|"ruin"\|"vendor"}]}` | **Interactions (v28, IX1 and IX2).** The one request for everything the E key does. The server re-checks reach and state; a refusal is error 4005. Chests are sent all on joining, then the ones that changed. An opened chest stays empty until its refill timer. |
| 0x28 | `fx` | S→C | JSON | `{kind:"fx-spawn", fxId, tick, seq, assetId, assetVersion: 1, seed, binding, phase, params?}` · `{kind:"fx-update", fxId, tick, seq, phase?, params?, hit?}` · `{kind:"fx-kill", fxId, tick, seq, fade}` (v30, `MessageType.Fx`; persistent rows ride snapshot/delta as `FxState` alongside `Action`) | **FX presentation (M-FX).** Transient cosmetic spawns/updates/kills; server owns phases, client owns age/seeds. See `packages/protocol/src/fx.ts`. |
| 0x20 | `duel` | C→S / S→C | JSON | C→S `{kind:"duel", action: "challenge" \| "accept" \| "decline" \| "yield", target?}` (`challenge` names the target's wire id); S→C `{kind:"duel", tick, state: "challenged" \| "accepted" \| "declined" \| "expired" \| "started" \| "ended", a, b, reason?, winner?}` | **Duels (M5).** Consensual PvP: `challenge` → the target accepts or declines (challenges expire after 30 s); first blood, yield, or a 5 min timeout ends it. While dueling, the pair may hurt each other — players may not hurt players they are not dueling (player-vs-creature blows are unchanged). A duel death carries no death penalty. Challenges/accepts go to the pair; starts/ends broadcast. Shares the pickup rate limit; bad shapes 4003, nothing to accept/decline/yield 4005. | 

## Authentication (slice 1.4)

A `hello` carries **exactly one** of three shapes; carrying both, neither,
or any malformed shape is rejected as 4003 (no connection close):

- **Credentials hello** (login): `{protocol, client, want_snapshot,
  username, password}`. Username: 3–32 chars `[A-Za-z0-9_-]`. Password:
  8–128 chars. The server looks up the account and verifies the password
  with argon2id. Unknown users get the same generic 4002 as wrong
  passwords, after a dummy-hash verification so timing is similar.
- **Token hello** (reconnect): `{protocol, client, want_snapshot, token}`,
  where `token` is the 64-lowercase-hex session token from a previous
  `welcome`. A valid, unexpired token skips the password check entirely.
- **Migration hello** (region hand-off, WORLD-SERVER-SPEC §6):
  `{protocol, client, want_snapshot, migration, ticket}`. The region the
  player is leaving sends `bye` with `redirect: {endpoint, migration,
  ticket}`; the client closes, connects to `endpoint` and sends this hello.
  The ticket is 32 random bytes made for this one hand-off. Only its
  SHA-256 travels in the migration record, and the target region checks it
  before it spawns anything, so neither the world server nor its logs can
  replay it. The target answers with its own `welcome` and session token.
  A refused ticket is a plain 4002. The client then reconnects to the
  region it came from with its old token, and that region still has the
  player until the target commits. A ticket works once.

On success the server answers `welcome`, which now includes
`session_token`: a 256-bit opaque token (`crypto.randomBytes(32)` hex).
The client stores it and presents it on the next `hello` to skip login.

**Two different lifetimes — don't confuse them:**

- **Session token TTL** (auth): default 24 h. In-memory only; sessions die
  with the server process (accounts are durable in CSV, sessions are
  not). An expired token is rejected with 4002 and the client must log in
  again with credentials.
- **Player reconnect grace** (gameplay): default 30 s. The player entity
  survives a disconnect for the grace period. A *valid auth token*
  reconnecting inside the grace window re-attaches the SAME player entity;
  after the grace window it spawns a fresh entity — no new login needed
  either way, as long as the auth token is still alive.

**Rate limiting.** Failed auth attempts are counted per remote IP in a
sliding window (default 5 failures per 60 s). A successful login clears the
IP's failure record. When the budget is exhausted the server closes the
connection with a generic 4002 ("too many attempts") — it never says which
credential was wrong.

**Failure semantics.** 4001 (protocol mismatch) and 4002 (auth failed) close
the connection. 4003 (malformed) leaves it open for a retry. Every auth
failure uses the same generic message; passwords, hashes, and tokens are
never logged — only the client label and `via=password|token`.

**Registration (slice 1.4+, protocol v4).** The login screen's "Create
account" sends `register` (0x0b) instead of `hello`: same username/password
rules as the credentials hello, validated by the same Zod discipline
(`RegisterSchema`, strict). The server hashes with argon2id *before* the
credential store sees it, creates the account, mints a session, and runs
the exact same join path as a credentials hello (`joinWithSession` —
welcome + snapshot, entity spawn). A taken username answers 4002
"username is taken" and closes; registration shares the per-IP auth
budget, so probing usernames burns the same budget as probing passwords.
The endpoint is a dev convenience — `MMO_ALLOW_REGISTER=0` (or the
`allowRegister` gateway option) disables it; disable it before any public
deployment. The `seed:user` CLI remains for headless provisioning.

Notes:

- The server applies each client's latest intent to the next tick; delivery
  is implicitly acked by subsequent deltas. Stale intents (older than the
  last applied tick) are dropped and counted.
- Client reconciliation model (interpolation vs prediction) is a Phase 3
  decision; the catalog supports either.
- Schema addition for `intent`: `table IntentMessage { client_tick: uint64;
  entity: uint64; intent: PlayerIntent; }` (slice 1.3, additive, DRY — one
  schema).

## Characters (protocol v5)

A player plays a **character**: a name and a look, owned by the account
(stored in `characters.db`, SQLite, next to `users.csv`). A client that
lets the player choose sends `characters: true` in its `hello` or
`register`. After authenticating, the server answers `account` (0x0c) —
the account's characters — and waits: the session is authenticated but
not in the world (no entity, no deltas). The client then sends:

- `create_character` (0x0d) `{name, look}`: the server checks the name
  (3–16 letters, `'` or `-`, starting with a letter; unique on the
  server, ignoring case), the account's limit (8), and the look, stores
  the character, and answers `account` again with `created` set.
- `enter_world` (0x0e) `{character}`: the server spawns the avatar with
  the character's look and answers `welcome` (with `character`) +
  snapshot, exactly as a join.

**Look** (`@mmo-engine/art` `CharacterLook`): `{gender: "male" |
"female", parts: {slot: partName}, colours: {slot: "#rrggbb"}}`. Parts
are the Modular Fantasy Hero pack's (`Chr_Head_Female_04`, `Chr_Hair_12`,
…); a missing body slot is the starter armour (set 01), a missing detail
slot is empty. What a **new** character may choose is the game's
(`content/character-creation.json`, `MMO_CHARACTER_CREATION`, EB7); with
no such file the engine's defaults apply, which are the starter armour
and no attachments, with the appearance chosen: face (which brings the
eyes), hair, eyebrows, facial hair (men), ears, and the colours of skin,
hair, stubble, scars and body art. The server validates against the
pack's part catalog when it has the art (`MMO_CHARACTER_CATALOG`,
default the converted pack under `assets/`), and structurally otherwise,
then stores the look in canonical JSON.

A **character is in the world once**: entering it while another session
plays it ends that session (4005 "entered the world elsewhere", then
close) and removes its avatar. A session remembers its character, so a
token reconnect after the grace period re-enters as it directly
(`welcome`, no `account`). Without `characters: true` (the editor, tools,
older flows) a login joins at once as the account's first character, or
with a default look when it has none.

**Appearance on the wire.** Every entity with a look carries the
`Appearance` component (ComponentId 10): `{look: string}`, the canonical
look JSON. Configuration, like BodyConfig: in every snapshot, in deltas
only when it changes (the server interns looks, so the diff compares
ids). Clients assemble the modular character from it — players now, enemy
humans later.

## Combat (protocol v6)

Intent buttons (PlayerIntent.buttons): `Attack` 0x02 and `Dodge` 0x08 act
on the press, `Block` 0x04 while held (with `ToggleFlight` 0x01). The
client sends left mouse as Attack, right mouse held as Block, Q as Dodge.

The server's CombatSystem runs each character's move — the moves, their
clips, timings, chain windows and travel are shared data
(`@mmo-engine/protocol` `COMBAT_MOVES`) — and sends it as the **Action**
component (ComponentId 11): `{move: u16, started: u32 tick, seq: u8, yaw:
f32}`. `move` 0 is none; `seq` changes with every new move (the same move
again restarts); `yaw` is the move's facing. Clients play the move's clip
from `started` and face `yaw`; the server alone moves the character (the
walk slowed to the move's `moveScale`, plus its `advance` — a lunge, the
roll's 4.5 m).

The sword combo is three hits: an attack pressed in a hit's chain window
queues the next hit, which starts when the hit lands (facing where the
player then looks); with nothing queued, the hit's recovery plays (and a
press early in it still continues the combo). Block held raises the
guard (walking at 35%); attack while guarding bashes with the shield.
Dodge rolls the way you move (or look). Moves start only on the ground.
Damage and hit reactions are a later step.

## Movement: walking, swimming, flying

- **`Locomotion` component** (`mode: u8, abilities: u8, breath: f32`),
  a SoA block appended to `Snapshot` and `Delta` as `locomotions` (older
  snapshots without it decode with no rows). `mode` is `LocomotionMode`
  (0 ground, 1 swim, 2 fly); `abilities` is a bit set of `Ability`
  (0x01 swim, 0x02 fly); `breath` is the air left, 1 = full lungs.
  Players spawn able to swim; the server grants flight
  (`MMO_PLAYER_ABILITIES=swim,fly`, or the gateway's `playerAbilities`) —
  expansions (mounts, spells, gear) set the bits per entity.
- **`Stamina` component** (`current: f32, max: f32`), a SoA block
  appended to `Snapshot` and `Delta` as `staminas` (older snapshots
  without it decode with no rows, like `locomotions` before them).
  Drained by exertion — dodges (20), attacks (10), jumps (8), swimming
  (10/s) and running (6/s); back at `staminaRegen`/s after a 1 s
  cooldown. Combat move starts spend through it: an unaffordable dodge
  or attack never fires (guards stay free). Climbing has no locomotion
  system yet, so nothing drains for it. `maxStamina` is a stat drive
  (StatsSystem, share-preserving like `maxHealth`).
- **Intent fields.** `my` is the up/down wish (−1..1): swim or fly up and
  down; on the ground it does nothing (jumping is the `jump` flag).
  `buttons` bit `IntentButton.ToggleFlight` (0x01) takes off or lands on
  the press (held across ticks it toggles once). The client binds Space
  (jump / up), C (down) and F (flight).
- **Swimming** (server, CharacterSystem) starts where the water under you
  is at least 1.3 m deep and you are below its surface; the water surface
  comes from the baked world (`water_level` map: sea and lakes). Afloat,
  the head stays above the surface; `my < 0` dives to the bottom. The
  breath drains while the head is under (30 s of air) and comes back 3×
  as fast; with none left the swimmer is pushed up and loses 10 health a
  second. Back in the shallows you stand and walk. Swim speed 3 m/s.
- **Flying** has no gravity: `my` climbs or descends at 6 m/s, up to
  250 m above the ground, at 12 m/s across. Descending onto the ground
  lands; into deep water, swims; toggling off mid-air falls.

## Quests and dialog (P1, on 0x11)

Quest messages ride the chat envelope (0x11) like parties and guilds. They
are additive kinds, so older clients ignore them. Types: `@mmo-engine/protocol`
`quests.ts`.

| Direction | Message | Meaning |
|---|---|---|
| C→S | `{kind:"quest", op:"talk", npc}` | Open an npc's dialog. Refused ("nobody to talk to there") outside its talk range (default 6 m). Talking also counts toward any "talk to" step. |
| C→S | `{kind:"quest", op:"reply", index}` | Pick a reply of the open dialog by its `index` (as sent). Its action runs (take or hand in a quest), then its next node shows, or the dialog closes. |
| C→S | `{kind:"quest", op:"close"}` | Close the dialog. |
| C→S | `{kind:"quest", op:"abandon", quest}` | Drop a quest in progress. |
| S→C | `{kind:"npcs", npcs:[{id, name, x, z, marker}]}` | On entering and after every change: quest givers, where they stand, and `marker` `"offer"` (a quest to take), `"ready"` (one to hand in) or null. |
| S→C | `{kind:"quests", quests:[QuestView]}` | The whole log on entering and after every change. `QuestView`: `{id, name, giver, giverId, summary, state:"active"\|"ready"\|"done", steps:[{text, done, progress, target}], rewards:[{base, count}]}`. Only done steps and the current one are listed. |
| S→C | `{kind:"dialog", npc, name, text, replies:[{index, text}]}` · `{kind:"dialog", npc, closed:true}` | The open dialog: only the replies whose conditions hold are sent. Closed when picked to an end, on `close`, or when the character walks out of range. |

Refusals come as system chat lines (`{kind:"chat", channel:"system", text}`). Quests need a character: an account playing without one gets no log.

## Dungeon instances (D4, on 0x11)

Additive kinds on the chat envelope (0x11), like quests. The region's
`InstanceManager` and each instance's gateway handle them
(`packages/engine-core/src/dungeons/`).

| Direction | Message | Meaning |
|---|---|---|
| C→S (region) | `{kind:"dungeon", op:"enter", entrance}` | Ask for a run at an entrance (within its radius). Starts one for the party members online, or lets a member back into their party's run. Refusals are system chat lines. |
| S→C (region) | `{kind:"dungeon", op:"transfer", endpoint, token, instance, dungeon}` | Go play there: connect to `endpoint` and say hello with `{token}`; you enter as the same character, at the dungeon's entrance. Sent to each member. |
| S→C (instance) | `{kind:"dungeon", op:"state", dungeon, secondsLeft, creaturesLeft, bossLeft}` | On entering and every 5 s. |
| C→S (instance) | `{kind:"dungeon", op:"state"}` | Ask for the state now. |
| S→C (instance) | `{kind:"dungeon", op:"ended", outcome, items}` | The run is over: `outcome` `"cleared"`, `"timeout"` or `"abandoned"`; `items` this character earned, put in their bag in the region. The instance closes shortly after; reconnect to the region with its own token. |

## Session & reconnect semantics (slice 1.3, auth updated slice 1.4)

- **Identity.** The server-issued session token is the client identity.
  The first credentials `hello` spawns a player entity (Transform +
  Velocity + PlayerIntent + Health + Locomotion) and binds it to the session; the
  binding is `session_token → player_entity` for the life of the session.
- **Authority.** A client drives ONLY its own player entity. Intents naming
  any other entity are rejected with `error` 4003 and never reach the sim.
  Stale intents (`client_tick` ≤ last accepted) are silently dropped and
  counted (`droppedIntents`), so a client sends at most one intent per
  server tick (the mirror client holds a later change for the next tick).
  Intents carrying a non-finite number are rejected with `error` 4003; the
  horizontal move (`mx`, `mz`) is capped at length 1 and `my` at ±1 (the
  server owns the speed).
- **One join per connection.** A `hello` or `register` on a connection
  that has joined, or while one is still being checked, is refused with
  `error` 4003 and changes nothing.
- **Grace period.** On disconnect the session is parked, not deleted: the
  player entity survives a configurable grace period (default 30 s) so a
  quick reconnect re-attaches seamlessly. Reconnecting with the same
  session token inside the grace window rebinds the socket to the SAME
  session and player entity, then the server sends a fresh `welcome` +
  full `snapshot`.
- **Takeover.** A token connecting while its session is still live takes
  over: last connection wins, the old socket is superseded (closed), the
  player entity is untouched.
- **Expiry.** When the grace period elapses with no reconnect, the player
  entity is despawned and the game session (and its token binding) is
  deleted; the next credentials `hello` spawns a fresh entity. A fresh
  player entity for a still-valid auth token follows the same rule.
- **Heartbeat.** The server pings every 5 s; 3 missed pongs drops the
  socket (the session still gets its grace period). Client→server `ping`
  is echoed as `pong` with the same payload for RTT.
- **Broadcast.** Phase 1 fans every tick's delta to every connected client;
  no interest management (documented scaling lever, not a Phase 1
  feature). Per-client state (send queue, acked tick, resync flag) exists
  so reconnects, slow consumers, and later interest filtering have a home:
  a client whose queue overflows is reset to a full snapshot
  (`needsResync`).
