# `@mmo-engine/kit-social`

Who a character knows. It is a kit, not a part of the engine: nothing in
`@mmo-engine/engine-core` imports it, and a game that wants a different idea
of a guild does not have to work around this one.

It is the sixth and last of the kits, and it was the hardest to get out,
because the engine's hold on it was not a name. The gateway *built* all three
books itself. A thing you construct is a thing whose shape you have already
decided, and no amount of asking politely afterwards makes it replaceable.

## What is in it

Three books and what each writes through to:

| Export | What it does |
| --- | --- |
| `GuildBook` | Four ranks, up to 500 members, one guild per character, a MOTD and a change log for officers |
| `PartyBook` | Up to six members; the leader invites, kicks and promotes, invites lapse after 60 s, a logout is dropped after 5 minutes |
| `FriendBook` | Up to a hundred names a character follows, kept across a restart |
| `SqliteGuildStore`, `SqlitePartyStore`, `SqliteFriendStore` | Write-through SQLite storage, with `memoryGuildStore`, `memoryPartyStore` and `memoryFriendStore` for a harness |

The numbers are this kit's, not the engine's, and every one of them is
exported: `GUILD_MAX`, `GUILD_INVITE_TTL_MS`, `GUILD_LOG_KEEP`, `PARTY_MAX`,
`INVITE_TTL_MS`, `OFFLINE_TTL_MS`, `FRIEND_LIMIT`. A guild of twenty with a
five-minute invite is an edit here and nothing else.

## How a host finds it

Not by port, and not ready-made. A party is not a system the gateway ticks;
it is state the gateway reads on a player's op. So `modules/social/server.js`
publishes a **factory** on `ctx.stores` — `SocialBooks`, one call, three books
— and `server.ts` calls it with the stores *this boot* settled on:

```js
ctx.stores.socialBooks = {
  open: ({ guilds, parties, social, clock }) => ({
    guilds: new GuildBook(clock, guilds),
    parties: new PartyBook(clock, parties),
    friends: new FriendBook(social),
  }),
};
```

The factory rather than three finished objects, because only the host knows
what to build them over: in fleet mode `SocialWorldSync`'s tracked stores
stand in front of the module's SQLite ones, and that is settled after every
module has run. The module publishes the knowing-how; the host supplies the
what.

An absent module is a feature that run lacks, not an error. Drop
`modules/social` and the gateway gets `NO_GUILDS`, `NO_PARTIES` and
`NO_FRIENDS`: every op is refused with a reason a player can read ("guilds are
not enabled here"), and the rest of the world runs. Before `ES5u` it got books
over in-memory stores instead — guilds worked, and quietly persisted nothing.

## What the engine keeps, and why

Four things, each declared on the engine's side because neither this kit nor
any replacement owns them.

**The wire schemas.** `GuildOpSchema`, `PartyOpSchema` and `FriendSchema`, and
with them `GUILD_RANKS` and `GUILD_MOTD_MAX`, which the schema is built from.
The gateway parses a client's message before anything here sees it, so those
four rank names and that 200-character cap are the protocol's limits rather
than this kit's rules. It is an honest line but not a comfortable one: a kit
that wants a fifth rank is a protocol change, not a swap. Widening it is
`ES8`'s problem, not a thing to fake here.

**The records and the stores they are kept in.** `GuildRecord`, `GuildStore`,
`PartyRecord`, `PartyStore`. A region's guilds are a hot cache of the world
server's copy, and keeping those in step is infrastructure, so
`world/social-sync.ts` stays in the engine — and it names these. The
interfaces are the engine's vocabulary; the SQLite implementations are here.

**`SocialStore`.** The exception. A friends list and a *block* list are kept
in the same file, and blocking is the gateway's own rather than a game's, so
the store stays where the block list is. `FriendBook` writes through to the
engine's store rather than bringing one of its own.

**The three book interfaces.** `GuildBookApi`, `PartyBookApi` and
`FriendBookApi` in `engine-core/src/net/social.ts`, with their absent forms.
Thirty-eight members in all. They are written out as a contract rather than
inferred from these classes, which is the whole point: a game implements one
instead of subclassing ours.

## What it costs to change

| You want | You do | It costs |
| --- | --- | --- |
| A guild of 20, or a party of 40 | Edit the constant | Nothing. Restart the server |
| Ranks with different powers | Edit `POWER` and `GUILD_RANKS` | The rank *names* are in the engine's wire schema, so new names are a protocol change |
| Guilds stored somewhere other than SQLite | Implement `GuildStore` | Nothing here changes; pass yours to the factory |
| An entirely different idea of a guild | Implement `GuildBookApi` | Twenty members to answer, and the gateway never knows |
| No guilds at all | Drop the module | The gateway refuses guild ops with a reason |

## Tests

`test/kit-boundary.test.ts` holds this kit's side of the engine line: it
reaches the engine only through its public entry, imports no other kit, and
asks for a named list of engine exports rather than a count. The engine's side
— that nothing in `engine-core/src` names a book or a SQLite social store —
is pinned in `engine-core/test/net/social-books.test.ts`.

The rest of the suite moved here with the code it covers: the guild and party
rules, the friends list, the two SQLite stores, the gateway's social ops
end to end, and the world-sync round trip. Those last two build a real
`Gateway` over this kit, which is what a kit's suite is for — the engine's own
suite proves the gateway runs *without* it.
