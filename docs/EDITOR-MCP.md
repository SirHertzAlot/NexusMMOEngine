# The editor as an MCP server

Let an AI agent (Claude Code, or any client that speaks the
[Model Context Protocol](https://modelcontextprotocol.io)) work on your
game the way you do in the editor. It can read the content, save it
through the same checks the editor runs, and run it. The agent works
from your own tools; nothing AI appears inside the editor.

## Connect

**Claude Code** picks it up from the repository's `.mcp.json` when you
open this checkout. Approve the `nexus-editor` server when Claude Code
asks.

**Any other client** runs this command over stdio from the repository root:

```sh
node scripts/editor-mcp.mjs
```

`npm run mcp` does the same thing from a terminal. Don't put it in a
client's config, because npm prints its own banner on stdout ahead of the
protocol.

The server builds the editor's Node side first (a few seconds when it is
already built). If a package the editor uses has never been built, it
says so on stderr and exits. Run `npm run build --workspace apps/editor`
once to fix that.

## What the agent can do

| Tool | What it does |
|---|---|
| `list_documents` | The documents it can read and save, by kind, with where each kind lives |
| `read_document` | One document's content and its `version` |
| `save_document` | Save or create one, through the editor's validation |
| `list_problems` | Everything the Problems panel would show |
| `content_catalog` | Every species, creature, item, prefab, PICG asset, scene and quest |
| `ecs_graph` | The engine's systems and components, each with its `file:line` |
| `play_mode_status`, `play_mode_start`, `play_mode_stop` | The editor's play-mode game server |
| `run_playtest`, `playtest_status` | Run a saved playtest scenario and read how it went |

The document kinds are:

| Kind | Files |
|---|---|
| `scene` | `content/scenes/<name>.scene.json` |
| `rules` | `content/rules/<name>.json` (an absent file reads as the engine default) |
| `gameplay` | `species` (`content/species/species.json`), `refining` and `reagents` (both read the whole `content/crafting/recipes.json`; a save writes only its own section and is refused if it changes the other) |
| `prefab` | `content/prefabs/<name>.prefab.json` |
| `playtest` | `content/playtests/<name>.playtest.json` |

The reading and saving tools work whether or not the editor is open.
The play-mode and playtest tools need it running
(`npm run dev --workspace apps/editor`, or `npm start -- --dev`). Without
it they say so and start nothing. Set `MMO_EDITOR_URL` in the server's
environment if the editor runs anywhere other than
`http://localhost:5174`.

A playtest can take longer than a client waits for one call, so
`run_playtest` returns as soon as the run starts. `playtest_status`
answers `running: true` until it ends, then returns the run with its
assertion results. If the editor's reply is lost on the way, it reads the
run from the editor's own history instead. Only one run happens at a time.

## Saving is checked, and versioned

A save goes through the same host function the editor's own panel uses.
When the game would refuse the document, the save writes nothing and
lists every issue, exactly as the panel shows them.

Every read returns a `version`, which is a hash of the file. To save an
existing file, the agent passes back the version it read. If the file
has changed since then (you saved it in the editor, or the agent's own
earlier save did), the save is refused with `conflict: true`, and the
agent reads it again before trying once more. A new document is saved
with no version, or with `"absent"`.

Every write is an ordinary file under `content/`, so `git diff` shows
exactly what the agent changed. An open editor shows the change the
next time it reads the file.

## What it refuses

| Refused | Why |
|---|---|
| Anything under `assets/` | The art is licensed and confidential. Every name goes through its kind's whitelisted resolver, and every resolved file must sit under `content/`. |
| Deleting or renaming | Out of scope for now. The agent can create and change files, and the rest is yours to do. |
| A save without the current version | It would overwrite a change the agent has not seen. |
| The play-mode login | The play-mode tools drop the editor's admin username, password and load-test accounts from everything they pass on. |

## What it does not do yet

- **Your unsaved edits in an open editor are not protected.** The
  version check stops the agent from overwriting your saved work, but
  the editor's own panels still save whatever they hold. If you have a
  scene open with unsaved changes and the agent saves that scene, your
  next save replaces the agent's change. The same check for the
  editor's panels is `MCP2` on the [roadmap](ROADMAP.md).
- No viewport screenshots or rendering, and no other document kinds
  beyond the five above. The others are readable only through the
  catalog and the problems list.
