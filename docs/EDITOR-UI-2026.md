# Editor UI 2026 — rebuilding the editor from the Aether mockups

Status: design note, written 2026-11-22 from the two mockups the owner sent.
Scope: `apps/editor` and the `modules/*/editor` panels it mounts. The game
client is a different surface and keeps its own kit
(`apps/client/src/ui/kit/`, PR #737).

## 1. What the two references are

They are two different products, not two skins of one. Both are
single-page mockups built on Arena's Code Arena; neither is runnable
engine code, and nothing is copied from them.

| | **Functionality reference** | **Styling reference** |
|---|---|---|
| Title | Aether Engine — ECS Editor & Game UI SDK | AetherForge Studio — ECS Game Authoring |
| Role | what the editor should **do** | how the editor should **look** |
| Top-level tabs | Scene Editor, UI SDK | Design, Runtime, Code, Git, UI Kit |
| Shape | one screen, everything docked into it | five modes over one shared frame |
| Density | very high, decorated | very high, quiet |

The owner's instruction: take the functionality from the first and the
visual language from the second. The two are compatible, because the
first one's feature set fits inside the second one's frame almost
one-for-one: its eight-tab bottom dock collapses into the styling
reference's four-tab dock, and its floating viewport card is the same
idea as our existing summoned-widget authoring stage.

## 2. Screen-by-screen map

Read as: **what the functionality mockup shows** → **where we stand**.
"Differs" means the capability exists and the rebuild is presentation;
"missing" means there is no code behind it today.

### 2.1 Shell chrome

| Mockup element | Today | Verdict |
|---|---|---|
| Product mark + mode tabs (Scene Editor / UI SDK) | Five workspaces on one strip — Design, Runtime, Code, Git, UI Kit (`ui/widget-catalogue.ts`, `EP1`). It was one strip of 17, then four mode tabs over the 17 (`EU13`), and is five now | **Matches** — the seventeen are not lost, they are panels with a home in the catalogue: a stage, the inspector, a dock tab, or a widget summoned over the viewport |
| No menu bar | None since `EU15`: the product mark, the search and the profile. Where each of the 28 old items went is `ui/menu-map.ts` | **Matches** — the mapping is kept as data and tested, so the deletion can say what it removed |
| Panel interiors | The same twelve primitives everywhere, on the language's tokens since `EU18`: 4px radius, 2px on chips and badges, controls 20-26px, 11px body | **Matches** — measured in the running editor, not read off the source |
| Transport: play / pause / step / stop + EDIT MODE label | The transport, `ui/forge-transport.tsx` (`EU14`); it was a segmented control, a split Play button and three loose icons until then | **Matches** — the setups keep their menu behind the caret, because the reference has no equivalent and dropping them would lose capability |
| Branch chip `main ↓0 ↑0` | `/api/editor/vcs` status returns branch and per-file state (`vcs-host.ts`) | **Differs** — data exists, chip does not |
| Blender / server / VS Code status chips | server link exists (`server-gate.ts`); Blender and VS Code do not | **Partly missing** |
| Breadcrumb `SCENES / ARENA_SANCTUM / WORLD_ROOT` (styling ref) | deep links `#/workspace/view/selection` already encode exactly this path | **Differs** — the data is already in the URL, it is simply not drawn |
| Status bar: counts, selection, guard, locality | status strip exists | **Differs** |

### 2.2 Hierarchy / outliner

| Mockup element | Today | Verdict |
|---|---|---|
| Object tree with nested sub-entities | hierarchy dock in the authoring view (`authoring-view.tsx`), scenes tree (`scenes-panel.tsx`) | **Differs** |
| Component chips per row (Health, Wander AI, …) | not drawn on rows | **Missing** (cheap) |
| Per-row component count badge `8C` (styling ref) | not drawn | **Missing** (cheap) |
| Filter box | exists | **Exists** |
| `NEW GAME OBJECT`, delete selected | authoring shelf verbs dispatch live | **Differs** |

### 2.3 Systems & modules list (left, lower)

| Mockup element | Today | Verdict |
|---|---|---|
| Every system with live entity count (`8e`) | `/api/editor/graph` + `ecs-graph-model.ts` index systems and their component access | **Differs** — we hold richer data (reads/writes/excludes, declared vs inferred) and show it only in the H4 footprint panel |
| Per-system component signature chips | same source | **Differs** |
| Per-system enable toggle | module enable/disable exists (`modules-panel.tsx`); per-system does not | **Partly missing** |
| Tick cost per system (`0.000ms`) | not surfaced in the editor | **Missing** — the numbers exist on the server tick, nothing pipes them in |

### 2.4 Viewport

| Mockup element | Today | Verdict |
|---|---|---|
| Gizmo toolbar (select/move/rotate/scale, global/local, snap, layers, pivot) | `scene-viewport.tsx` + `collider-overlay.ts`, no gizmo set | **Mostly missing** |
| Viewport mode segment SCENE / GAME / PREFAB (styling ref) | play mode is a workspace switch, not a viewport segment | **Differs** |
| Stats overlay (FPS · entities · draws · tris) | partly, in debug overlays | **Differs** |
| Axis widget | missing | **Missing** (cheap) |
| Floating selection card with grouped component editors | **this is already our design** — the authoring view summons floating widget stacks on selection (`authoring-view.tsx` header comment, EDITOR-AUTHORING.md) | **Exists** — restyle only |
| "Suggested for this context" recommendation | the add-shelf relevance rules already do this | **Exists** |

### 2.5 Inspector

| Mockup element | Today | Verdict |
|---|---|---|
| Name + tag dropdown | exists | **Differs** |
| State segment ACTIVE / SLEEPING / DISABLED (styling ref) | no entity state concept in the inspector | **Missing** |
| Details / Components / Modules tabs | single scroll | **Differs** |
| Component cards with per-component byte size and archetype bitmask | `ecs-footprint.tsx` has per-component access and live values; byte sizes and the archetype mask are not shown | **Partly missing** |
| Component rows with a letter badge and a field summary | plain rows | **Differs** |
| `ADD COMPONENT` | add shelf exists | **Differs** |
| Utility systems with "Enroll +Rotator" buttons | no enrol affordance | **Missing** |
| Decomposition / sub-entity list | hierarchy covers it | **Differs** |
| FOCUS / CLONE / DELETE actions | partial | **Differs** |

### 2.6 Bottom dock — eight tabs in the functionality reference

| Tab | Today | Verdict |
|---|---|---|
| **Code** — file tree over the project, editor, SAVE, open in VS Code / vscode.dev, collaborator lock banner | `/api/editor/files/:kind` is document-only (scene, playtest, build) by design, and refuses anything else; there is no source editor | **Missing** |
| **Terminal** | none | **Missing** |
| **Source Control** — branch, incoming changes, pull & merge, conflict guard, soft file locks | `vcs-host.ts` already does status / diff / log / stage / commit / pull / push / three-way resolve **and advisory soft locks in `content/locks.json`**; the Changes workspace draws it | **Exists** — the mockup's "Conflict Guard" is our lock API with a better name |
| **Assets** — prefab gallery with entity counts, import .glb, imported meshes, UI texture package | Art & audio workspace: Art Assets, Materials, Scale, asset inspector, model/rig preview | **Differs** — ours is a library, theirs is a spawn palette |
| **Blender** — live link, auto-import on save, send selection, a bridge add-on to copy | none | **Missing** |
| **Runtime** — discover running servers, attach, stream tick timings and bandwidth | `server-gate.ts` + `mirror-connect.ts` attach to a running server; discovery and the streams are not drawn | **Partly exists** |
| **Profiler** — SoA component storage, live vs reserved bytes, arrays and bytes per entity | nothing equivalent | **Missing** |
| **Console** | logs appear in several panels, no single console | **Partly missing** |

The styling reference folds these into four — Console, Code, Source
Control, Integrations — where **Integrations** is a status list (Blender
bridge, VS Code, UI layout, git worktree, runtime node). That grouping
is better than eight tabs and is what the rebuild should use.

Two of those four are built now. **Console** is `EU8`: the streams all
existed and the place to read them back did not. **Code** is `EU9`, and
not as the reference draws it — see the ruling in §5. What an embedded
editor would have given us that is worth having is that *the editor
knows where things are*: every system node in the committed ECS graph
carries `file:line`, so a click opens that line in the editor the person
already has. `code-handoff.ts` holds the path arithmetic and the
refusals (repository-relative only, never under `assets/`), applied
both in the button and on the host route; `code-host.ts` reports whether
`code` is on PATH and spawns it with an argv array, never a shell
string. Three routes to the same place, tried in order: the host spawn,
the `vscode://` URI, and the command on the clipboard — the last of
which is the only one left when the person's editor is not VS Code at
all.

### 2.7 UI SDK / UI Kit tab

Both references carry one, and it is **not an editor surface**: it is a
game-HUD component kit (buttons and states, ability bars with cooldown
sweeps, health and mana bars, a motion language of four named easings,
FairyGUI-style controllers and gears). This is the same ground as our
client style kit. See §5.

## 3. The gap list, in the order it should be built

Ranked by value over cost. Items marked (cheap) are presentation over
data we already hold.

1. **Design-language layer** — new tokens, chrome metrics, type scale. Restyles every workspace at once (see §4).
2. **Shell chrome rebuild** — breadcrumb, transport, branch chip, integration chips, status bar. (cheap, data exists)
3. **Inspector rebuild** — Details / Components / Modules tabs, state segment, component rows with letter badges and field summaries, archetype card, focus/clone/delete.
4. **Outliner badges** — component chips and counts per row. (cheap)
5. **Systems list with live counts and signatures** — surface what `/api/editor/graph` already indexes. (cheap)
6. **Per-system tick cost** — needs a server-side per-system timing feed; nothing exists today.
7. **Viewport gizmos and axis widget** — the biggest piece of genuinely new interactive code.
8. **Viewport mode segment** (Scene / Game / Prefab) over the existing play mode.
9. **Dock regrouping to four tabs**, with Source Control moved into it from the Changes workspace.
10. **Profiler panel** — per-component SoA footprint, live vs reserved. Needs a storage-stats endpoint.
11. **Console** — one place for the logs the panels each keep privately.
12. **Runtime discovery** — probe local ports, list, attach; the attach half exists.
13. **Code editor + terminal** — the largest and the most dangerous. See §5.
14. **Blender live-link** — a bridge add-on, a websocket, glTF import. Standalone; can come last.

## 4. The design language, as a token system

Measured from the styling reference's rendered DOM (computed styles, not
guesswork). It is Tailwind v4 with raw values and no custom properties,
so these are our names, not theirs.

### Palette

```
--fg-canvas      #05080E   page ground
--fg-panel       #050A12   panel ground
--fg-bar         #080D15   top bar       (95% alpha over canvas)
--fg-toolbar     #0A111B   toolbar       (95%)
--fg-dock        #070C13   dock + status (95%)
--fg-sunken      rgba(0,0,0,.30)   inputs, wells, command line
--fg-raised      rgba(255,255,255,.025)  selected chip, hovered row

--fg-line        #263646   hairline, 1px
--fg-line-soft   rgba(255,255,255,.08)  the common case
--fg-line-accent rgba(125,211,252,.18)  framing an active region

--fg-accent      #22D3EE   primary (cyan 400)
--fg-accent-text #53EAFD   accent used as text
--fg-accent-wash rgba(0,210,239,.10)  active tab fill

--fg-ok          #34D399   clean, connected, active
--fg-warn        #FFD236   sleeping, pending
--fg-bad         #FB7185   error, disabled
--fg-note        #EC6CFF   scripting / contextual
--fg-axis-x      #FB7185
--fg-axis-y      #A3E635
--fg-axis-z      #60A5FA

--fg-text        #D7E3F0   primary text
--fg-text-dim    #8FA3B8   secondary
--fg-text-faint  #5A6B7D   tertiary, mono metadata
```

Three semantic hues only (ok / warn / bad) plus one accent. Everything
else on screen is a grey. That restraint is most of why the styling
reference reads as calmer than the functionality one, which puts a
different hue on every component group.

### Type

Three families, each with one job:

| Family | Job | Sizes seen |
|---|---|---|
| **Rajdhani** 600 | labels, tab names, section headers; tracking .10–.16em | 9, 10px |
| **Inter** 400/500 | object names, prose, field labels | 10, 11px |
| **JetBrains Mono** 400/700 | values, IDs, counts, log lines, types (`F32 VEC3`), axis letters | 8, 9, 10px |

Nothing on the chrome is larger than 11px. Headers are made to read by
tracking and case, not by size. The only large type is the product mark.

### Geometry and density

```
radius:  0  chrome bars      2  chips      4  cards, controls, inputs
bars:    top 56   toolbar 36   status 28   dock 214 (resizable)
panels:  left 240   right 340   (at 1680 wide)
control: 24 / 28 / 32px tall;  icon button 28×28
spacing: 4px base; 8px between fields; 12px panel padding
border:  1px everywhere; no shadows on panels, no elevation ladder
```

### States

Hover lifts the ground by about 2.5% white. Selection is a 1px accent
hairline plus the accent wash, never a solid fill. The active dock tab
is a 2px accent underline on a 7%-accent fill. Disabled is `--fg-bad` at
low opacity on the label, not a greyed control.

### How this lands in our code

This was written as a plan and it was half right. The colour half went
as described: a token remap plus a chrome pass, no component rewrite,
finished in `EU12`-`EU16`, with 38 canvas and category colours left that
a `var()` cannot reach from a 2D context (`EU17`).

The half it got wrong is the geometry, and one line of it was wrong
twice over: the 126 hex values were called "a known cleanup list, not a
blocker", and when `EU16` re-counted them at 38 they were written off as
unreachable from CSS. `EU17` showed they were not — see its slice below.

The geometry. Colour reaches a panel through a
token; **a shape does not, because a shape is written in the component**
— `rounded-md`, `h-10`, `text-sm`, spelled by hand in ninety files. So
the editor could take every new colour and still be the wrong shape, and
that is exactly what it did until `EU18`, which put all twelve shared
primitives on the tokens above and redefined Tailwind's own type and
radius scales (`tailwind.config.js`) so the 780 panel-local spellings
follow. The rule worth carrying: **a design language that only the
colours obey is a palette swap.**

## 5. Conflicts, and how they are resolved

1. **The UI SDK tab is the client's kit, not the editor's — overruled
   by the owner in `EP1`.** Our client already has one
   (`apps/client/src/ui/kit/`, generated textures, three rules,
   contrast-checked), and the editor must still not adopt it as its own
   language. What this section got wrong was the conclusion: it dropped
   the **tab** because the **kit** behind it was the client's. The owner
   asked for the reference's five workspaces, so `UI Kit` is on the bar,
   and the resolution written here is what fills it — the existing HUD
   layout editor is its stage, drawn in the editor's language, composing
   the client's kit. The tab was never the conflict; adopting the kit
   would have been.

2. **FairyGUI appears in both references and we rejected it.** The
   styling reference's UI Kit tab is explicitly a "FairyGUI Composer";
   the functionality reference's SDK advertises FairyGUI controllers and
   gears. We evaluated FairyGUI on 2026-11-21 and rejected it as a
   runtime: it renders nothing on three r186, which we pin. The
   *patterns* it names — a controller driving named pages, gears binding
   properties to those pages — are good and are worth copying as plain
   React. The library is not.

3. **A code editor and a terminal in the editor cross a line we drew on
   purpose.** `files-host.ts` only serves whitelisted document kinds and
   validates every path; `vcs-host.ts` refuses to touch `assets/` whatever
   git says, because that art is licensed and confidential. An embedded
   editor over arbitrary source and a terminal would undo both. If we
   build them they need their own threat model, and "open in VS Code" —
   which both mockups also offer — gets most of the value for none of the
   risk. **Recommendation: build the handoff, not the IDE.**

4. **Engine core versus game IP.** The editor is an engine tool that
   authors game-side data, so it stays on the engine side of the split.
   Nothing in this rebuild should name our bestiary, our settlements or
   our quests; the mockups' sample content (Patrol Drone, Arena_Sanctum)
   is a reminder that the shell should be content-agnostic.

## 6. Slices

- **EU1** — token layer and chrome metrics; both themes selectable so the old one stays for comparison.
- **EU12** — *the port proper starts here.* `EU1`–`EU11` made the new
  language **available**; they did not make it the editor. `DEFAULT_THEME`
  stayed `m3`, so what anyone actually loaded was the old Material 3
  chrome with the context bar added on top of it, and the two bars said
  the same things one above the other. The default is `forge` now, a
  stored `m3` is ignored rather than honoured (the old code wrote the
  resolved theme back on every load, so `m3` sits in storage on almost
  every install without anyone having chosen it), the context bar stops
  asking which theme is on because it is the chrome, and the toolbar's
  server chip is gone because that bar already says what the server is
  doing. `?theme=m3` resolved for one slice longer, so a regression
  could be compared against the old look; `EU16` removed it.
- **EU13** — the mockup's mode tabs in place of the 17-tab workspace
  bar. Seventeen tabs in one strip showed a person everything the editor
  can do and nothing about what they are doing; it is two levels now,
  **Build · Content · Run · Project**, with only the active group's three
  to six workspaces under it. The grouping is data in
  `apps/editor/src/ui/workspace-groups.ts` (deleted in `EP1`, which
  replaces both levels with five workspaces) rather than a shape written
  into the strip, and `groupingProblems` reports any workspace missing
  from it or grouped after being deleted, so the test fails the day the
  two drift instead of the day someone notices a tab has vanished. Four
  groups, not the reference's five: the fifth is the UI SDK tab, which is
  the client's kit and out of the editor on purpose (§5.1). A mode opens
  its group's **first** workspace, not the last one visited — a tab that
  leads somewhere different each time is not a place.
- **EU14** — the transport, `apps/editor/src/ui/forge-transport.tsx`.
  One transport with a mode label, in place of a segmented
  Edit/Simulate/Play control, a split Play button with a dropdown and
  three loose icon buttons. `transportLabel` and `transportControls` are
  pure and are the only place that decides what it says and what it
  offers, so the question can be asked without mounting an editor — and
  the toolbar stopped keeping its own `canStop`. Two rules came out of
  it: the server's own state outranks the mode someone picked (a failed
  start said `Play` before), and every disabled button carries its
  reason, which the test and the capture both enforce. Starting,
  stopping, pausing and stepping did not move: `play-mode.ts` stays the
  only thing that touches the owned server. The play setups keep their
  menu behind the caret, because the reference has nothing equivalent
  and dropping them would lose capability.
- **EU15** — the `File / Edit / View / Window / Help` bar deleted, and
  every one of its 28 items mapped first. `apps/editor/src/ui/menu-map.ts`
  is that map — one row per item, naming where it lives now in a
  person's words — and `mappingProblems` reads it against the list of
  what the menus carried, in both directions, so an item dropped on the
  way across and a mapping for something that never existed each fail a
  test. The audit found that most of the `Edit` and `View` items were
  never menu-only: the shell's own key handler had owned them all along.
  Nine needed a new home and got one in the palette; the Help dialogs
  moved up to the shell with them. The capture opens the real palette and
  types what the map says to type, because the unit test proves the map
  is complete and only the running editor proves it is true.
- **EU16** — the old language deleted, which finishes the port. Its 31
  token values go out of `app.css`; `?theme=m3` and the stored-theme
  rules out of `theme.ts`, which is now a one-value type and the line
  that writes `data-theme`; the `theme !== "forge"` branch out of
  `dock-tabs.ts` with the half of `ACROSS` that pointed back at a dock
  that no longer exists; both `useTheme()` callers in the shell, one of
  which was choosing between two profiler panels; and the theme split in
  the before/after preview, which had been comparing a reskin.

  The deletion revealed what it was hiding: `app.css` defined every
  `--m3-*` role and `forge.css` redefined every one of them, so since
  `EU12` the editor had carried **two definitions of each name with one
  unable to win**. That is not a choice between two looks, it is one
  look and a decoy, and a decoy is what the next person to read the file
  mistakes for an alternative.

  `forge.css`'s 38 attribute selectors became plain ones. The running
  editor was shot before and after: 2,611 of 1,440,000 pixels differ,
  all of them inside the branch chip, which reports the working tree and
  so read `clean` in one shot and `13 changed` in the other. Nothing
  else moved, which is the only proof worth having that no rule
  depended on the old specificity.

- **EU18** — the panel interiors. `EU16` finished the chrome and the
  owner said what the shots showed: the chrome was theirs, the panels
  were not. Everything inside a panel is drawn from twelve primitives in
  `ui/components.tsx`, scaffolded on shadcn's web defaults — a 40px
  button, a 6px radius, a 14px body — so they had been taking the new
  colours and keeping the old shapes for five slices.

  All twelve read the tokens now, and none of them states a number of
  its own. That alone would not have been enough: ninety panel files
  spell `text-sm` and `rounded-md` 780 times between them, so the
  **scales** were redefined in `tailwind.config.js` rather than their
  spellings edited in ninety places. `text-sm` is the body size now, and
  what the body size is stays one line in `forge.css`.

  The sweep then turned up the drift in its second form: 46 panels wrote
  `className="h-8"` on a shared control, every one of them written to
  shrink a default that was too tall. After this slice each of those
  makes its control *taller* than the eighty-nine around it — **a
  workaround outlives the problem it was written for and then becomes
  one** — so they are deleted, and a test fails the next.

  The gate is deliberately two halves: a source test for what the files
  say, and the capture harness for what the browser computed (button
  22px, input 24px, select 20px, radius 4px and 2px, body 11px), with
  before/after shots of four workspaces. The source half alone would
  have passed this slice happily on the day it was most wrong.

- **EU17** — the colours the editor *draws*. This slice was booked on a
  premise that turned out to be wrong, and the correction is the useful
  part: a canvas takes `ctx.fillStyle = "#f59e0b"` and not a `var()`, so
  these looked unreachable — but that is a fact about how a colour is
  **used**, and it says nothing about where the colour is **declared**.
  All 32 are forge.css names now, read out once through
  `getComputedStyle` by `ui/data-palette.ts`, which is also where each
  one says what it marks.

  Sweeping for them found colours nobody had counted, because they were
  not hex: six box-shadows and five dialog scrims written as `rgba()`
  inside inline styles. Two of those scrims were 0.4 and the other three
  0.5, which is not a decision anyone made — it is the fourth person to
  copy a line. One `--fg-scrim`.

  One thing changed appearance, on purpose: the curve editor in the
  particle panel is vendored (MIT, three.quarks-editor) and its defaults
  are for a white page, so it had been drawing a black curve with red
  handles on white inside a dark editor. The language is handed to it at
  the call site; the vendored file is untouched, so the next update from
  upstream is still clean.

  Everything else is pixel-identical: 230 of 6,400,000 pixels differ
  across four workspaces, all of them in the branch chip. The gate that
  matters is `capture-palette.mjs`, which serves the palette sheet twice
  — the second time with three tokens overridden — and fails unless the
  canvas came out different. **A picture of a palette proves nothing: the
  colours in it would look identical if they were still written into the
  code.**

  One correction while here: the "126 hand-written hex values" this plan
  has carried since `EU1` is not what remains. `EU11` took the 96 chrome
  ones. The 38 left are canvas and category colours — zone fills, map
  markers, axis colours — which a `var()` cannot reach from a 2D
  context; they need a named palette read through `getComputedStyle`,
  booked as `EU17`.
- **EU2** — shell chrome: breadcrumb and context chips, in
  `apps/editor/src/ui/forge-chrome.tsx`. The transport stays on the
  toolbar: it is a control, and duplicating it would give the editor two
  Play buttons. The chips are read-outs only, over the shared tool store,
  `editorSelection`, `playUiStore`, `/api/editor/vcs/status` and the
  shell's problem total. A conflict outranks a change in the branch chip,
  which is what the reference's "Conflict Guard" signal amounts to over
  the data `vcs-host.ts` already returns.
- **EU3** — inspector rebuild over the existing view-model.
- **EU4** — outliner badges; systems list with counts and signatures.
  Both built. The badges are `ui/outliner-badges.ts` (arithmetic) and
  `-view.tsx` (markup), on the Scenes Outliner — the ECS entity list had
  badged its rows all along, this tree never did. The systems half is
  `ui/forge-systems.tsx`: the graph is keyed by component, so the panel
  inverts it into one row per system and joins the profiler's tick costs
  by name. Neither side invents the other — no server means no cost
  column, not zeros.
- **EU5** — dock regrouped to four tabs; Source Control moves in.
  Built, once `EU8` and `EU9` gave two of the four tabs something to
  hold. Under forge the bottom dock is **Console · Problems · Source
  Control · Integrations** (`ui/dock-tabs.ts`); Material 3 keeps its
  Output / Problems / Bakes. Output and Bakes fold into the console,
  which already carries both streams, so the fold loses nothing. Two
  departures from the reference, both deliberate: Problems stays,
  because the reference has no validator over the content on disk and
  ours finds real breakage; and Code does not become a tab, because
  `EU9`'s answer is a handoff and the handoff belongs where the
  locations are. A layout saved under one theme opens the other's
  counterpart rather than an empty pane.
- **EU6** — viewport gizmos, axis widget, mode segment.
- **EU7** — profiler panel; per-system tick cost. It does NOT need a
  server feed: `TickTimings` in engine-core has recorded both since the
  gateway was written and the debug API serves them. What was missing is
  the budget. `ui/forge-profiler.tsx` draws every system as a share of
  the 33.33 ms tick. It used to carry a disclaimer about two windows —
  `p50`/`p99` from a 1,000-tick ring, each system's mean and peak running
  totals since the server started — because fixing that meant changing
  the tick path. `PERF-TT1` has since done it: the whole snapshot is one
  window, it carries `recent` (the last 120 tick durations) and `window`,
  and the panel draws the sparkline this row asked for with the budget
  dashed across it. A window that is still filling says so instead of
  claiming a full one, and a system's row says how many of the window's
  ticks it ran in.
- **EU11** — the themes reach the panels the rebuild never touched.
  Not a mockup row: it is the backlog `EU1` left behind. 138 colours in
  the editor were written out by hand, so no theme could reach them; 96
  are now the `--m3-*` token they were spelling out, and the five tokens
  the editor had been writing by hand (`--m3-warning`,
  `--m3-warning-container`, `--m3-on-success-container`,
  `--m3-inverse-on-surface`, `--m3-primary-bright`) exist in both
  stylesheets. `test/raw-colours.test.ts` holds the 41 that genuinely
  cannot be a variable — canvases, a popup window, a character's own
  appearance, a map legend — to an exact count per file.

- **EU8** — console; runtime discovery. The console half is built
  (`ui/console-log.ts` holds it, `ui/forge-console.tsx` draws it). We had
  the streams and no console: the play server's log was polled into the
  Server tab, bakes went to the Bakes tab, and the editor's own
  notifications flashed in a snackbar for 3.6 s and were gone — the worst
  of the three, because a line you cannot scroll back to may as well not
  have been shown. One bounded ring (1,000 entries) takes all three,
  filtered by source, level and text, and it polls nothing: whoever
  already polls the server log pushes into it, and the bakes store is
  mirrored by one subscription. Server lines take their level from the
  same `lineTone` the Server tab colours by, so the two cannot disagree.
  **Runtime discovery** is the other half, and it is built now:
  `runtime-host.ts` asks this machine's known ports what they are and
  `runtime-probe.ts` (pure) decides what each answer means. Nothing is
  identified from a port being open — the region gateway is the one that
  answers `GET /health` with the plain text "ok", the edge the one whose
  health is JSON carrying `core`, which is repeated as it stands because
  "the edge is up and the region is not" is the state that looks like
  the game being broken. Anything else that answers is reported as
  exactly that. It is a list rather than a port sweep, deliberately: a
  range scan would be slower, noisier, recognise no more, and an editor
  that quietly probes a hundred ports on someone's machine is not a
  thing to build by accident. The findings appear twice — read-only rows
  in the Integrations list, and in the inspector's connect form, where
  the ones that speak the game channel fill the URL field in
  (`ui/found-runtimes.tsx`). Filling in, not connecting: connecting
  signs in, and a button that says "found a server" must not also log
  you into it.
- **EU9** — VS Code handoff (not an embedded IDE). Built:
  `code-handoff.ts` (pure: parse `file:line`, the refusals, the URI and
  the copyable command), `code-host.ts` (`GET /api/editor/code`,
  `POST /api/editor/code/open`), `ui/open-in-code.tsx` (the chip), and
  every row of the systems list carries one. The `assets/` refusal is
  `vcs-host.ts`'s, restated here because this is the second tool that
  could cross that line. Still open: the Code tab itself, which needs
  the four-tab regrouping, and a file tree is not what it should hold.
- **EU10** — Blender live-link. Built, and the direction is decided by
  where the work happens: Blender pushes, the editor receives.
  `scripts/blender/mmo_live_link.py` is the add-on to copy (Blender's
  own Python and the standard library, nothing to `pip install`); it
  exports the selection to glTF and POSTs it to
  `/api/editor/blender/push`, which streams it into `assets/live/` —
  gitignored in full, served on loopback, refused by `vcs-host.ts` —
  so a work in progress cannot be committed by accident. The panel is
  the receiving end (`ui/blender-panel.tsx`), with the editor's own
  `ModelPreview` on the newest model. HTTP rather than a websocket: a
  socket would only buy editor-to-Blender commands and would need a
  modal timer in Blender's main thread to pump. Guide:
  [BLENDER-LINK.md](BLENDER-LINK.md).

- **EP1** — the shell's **shape**, `apps/editor/src/ui/forge-widgets.tsx`
  and `apps/editor/src/ui/widget-catalogue.ts`. `EU12`–`EU18` put the
  editor in the reference's language while leaving its structure alone:
  seventeen workspaces, four mode tabs over them, and a view-list in the
  left dock — three navigations answering the same question. The
  reference has five workspaces, one viewport that never leaves the
  screen, and everything else summoned over it and scoped to what is
  selected. `EP1` is that: one command bar, one stage per workspace, and
  a widget layer for the rest.

  The design decision worth stating is that **the catalogue came before
  the component.** A port that replaces navigation can lose a feature
  without failing anything — the editor still builds, still boots, still
  looks right, and the crafting rules are simply unreachable. So every
  one of the forty-eight panels the modules contribute has an explicit
  home (stage, inspector, dock tab, widget), and the test reads the
  modules' own source and fails both on a panel with no home and on a
  home with no panel. An uncatalogued panel is not dropped either: it
  comes back under `Unsorted`, which is a word a person will report.

  The catalogue's first obvious mistake would have been making the ECS
  and terrain viewports widgets, because they are panels like any
  other. They are not places to be; they are three ways of looking at
  one world, and the reference draws exactly that as a viewport switch
  (SCENE · GAME · PREFAB). So a workspace may have several stages in an
  order, and the catalogue names them — two of those panels are both
  titled "Viewport", which is true of each alone and useless beside the
  other.

  The strip over the viewport shows what the live scopes cover and puts
  the rest behind one popup, because "contextual" must not come to mean
  "unreachable". `ui/forge/capture-widgets.mjs` drives the real shell
  and fails unless the data grid renders *inside* a widget frame with
  the stage still underneath it.

- **EP2** — the two surface textures, `apps/editor/src/ui/forge/surface/`.
  The references' panels read as a material rather than a flat fill, and
  two images are why: a metal grain under the panel surfaces and a
  backdrop behind the empty space. They came with the owner's UI SDK and
  the owner confirmed they are theirs to publish, which is what lets
  these two sit in a public repo when editor captures otherwise keep art
  out of it — they are not under `/assets/` and not licensed from
  anyone.

  Both are `forge.css` tokens (`--fg-grain`, `--fg-backdrop`), because a
  look decision belongs where every other look decision is, and every
  rule that draws one states its colour first so a texture that fails to
  load degrades to the flat surface rather than to whatever is behind
  the panel.

  Two judgements are worth writing down. **An ornamental texture is not
  a noise texture:** at full strength the grain read as wallpaper, with
  recognisable shapes in the header bands, so it sits under a 95–97%
  wash of the surface colour — which is what the reference's own
  near-opaque gradient was doing. And **a picture belongs where there is
  nothing to read:** the backdrop goes behind `EmptyState` and nowhere
  else, because a picture behind something a person is reading is a
  picture in the way.

  The art is committed at the size it is drawn — 640px for a tile shown
  at 520px, 1280px for a cover — so 693 KB became 239 KB for the same
  picture. `capture-widgets.mjs` follows each resolved `url()` and fails
  on a non-200 or a body under a kilobyte: a 404 paints nothing, and
  nothing is indistinguishable from a deliberate flat surface.

- **EP3** — *the reference UI becomes the editor.* `EP1` had read the
  reference as a new home for the forty-eight panels the modules
  contribute; the owner's correction is that they do not get a new home:
  "you ARE adding the new UI as the replacement for the old UI but in
  terms of integrating old UI elements into the new UI, we aren't doing
  that". So the catalogue above is history, not the shipped design, and
  `widget-catalogue.ts` now describes four widgets rather than
  forty-eight homes.

  **The reference is one screen, not five.** Reading its own source is
  what settled it: the five workspaces do not swap screens — Code and Git
  only open the bottom dock on their tab, Runtime turns the viewport
  live, UI Kit lays a panel over it. So the port is an outliner, a
  viewport, an inspector, a four-tab dock and a status bar, and five
  buttons that change what is on them. That is why it replaces far more
  than it adds.

  **One document, three views.** `ui/scene-session.ts` owns the open
  scene — the `History` from `@mmo-engine/scene`, the selection, the
  validator's issues and the save — so the outliner, the viewport and
  the inspector are three views of one thing rather than three panels
  that each fetch. Selecting in any of them selects in the others
  because there is only one selection to set.

  **The create button invents nothing, and that is the test of it.** A
  game object is a scene node; its components come from the engine's own
  `COMPONENTS` registry at the defaults that registry states; it is
  written through the `/api/editor/scenes` save the editor already had.
  A Create form that wrote a node `validateScene` refuses would
  photograph exactly like one that works, so `test/new-object.test.ts`
  checks every draft against the real registry and the real document
  operations, and `capture-widgets.mjs` creates one against the running
  dev server and fails unless the outliner grows by one, the inspector
  opens on it carrying the component it was given, and the modules dock
  names it.

  **The context widgets are derived, not listed.** The reference draws
  Transform · Physics · Script · VFX, which are labels over a prototype's
  mock data and would have rotted the moment a module added a component.
  `widgetsForNode` offers Transform and Script plus one widget per
  component the selected object actually carries, labelled from the
  registry — so a module that registers a new component gets a widget
  for it with no change to the shell, and an unregistered component is
  still offered rather than silently hidden.

  **No route was added and no host was touched.** Everything the screen
  does was already served: `/api/editor/scenes` for the document,
  runtime discovery for Attach runtime, the VS Code handoff for Script,
  the console / problems / source-control / integrations panels for the
  dock, and `play-mode.ts` for the transport.

  **The layout is the reference's, not an arrangement of our panels.**
  The first pass kept our shell's furniture around the new parts — the
  viewport sat inside a titled dock panel with a workspace crumb bar over
  it, and Code, Git and UI Kit each replaced it with a panel of their own.
  The owner's words: "the scene view is a widget when it should be the
  MAIN VIEW and ONLY VIEW." So the crumb bar is gone, the side panels are
  plain asides with their own heads (OUTLINER, INSPECTOR) rather than
  tabbed dock panels, the viewport fills the middle edge to edge with no
  frame or title, and **no workspace can take it away**: Code and Git open
  the dock on their tab, UI Kit lays a note over a corner of the scene.
  The viewport's own tools moved with it — a rail on its left edge and a
  camera cluster in its top-right corner, where the reference draws them,
  instead of a toolbar across the top of the canvas (`chrome="hud"` on
  `SceneViewport`; the old bar is still what the other hosts of that
  component get).

  The gate is in the capture: every one of the five workspaces must have
  `[data-fg="stage"]` on screen **and** a drawing canvas inside it, so a
  workspace that swaps the scene for a panel fails the run rather than
  looking fine in four screenshots out of five.

  ### What this drops

  Forty-five of the forty-eight contributed panels are mounted nowhere
  now. Three survive, as the dock's own tabs: `ecs-console` (Console),
  `changes` (Source Control) and `ecs-integrations` (Integrations). The
  rest, in the catalogue's own groups:

  - Stages: `authoring.design`, `ecs`, `terrain`, `play`,
    `ecs-systems`, `hud.editor`
  - Inspector: `ecs-forge`
  - Scene documents: `scenes.document`, `flow.graph`
  - Data: `grids`, `tables`, `rules`, `crafting`, `content`, `grid`,
    `query`, `audit`
  - Characters: `characters.records`, `characters.creation`
  - Art and audio: `animation`, `materials`, `scale`, `audio.panel`,
    `vfx.editor`, `assets`, `vfx.budgets`, `ecs-blender`
  - Story: `story.editor`, `quests`, `strings`
  - Procedural content: `dungeons`, `bake`, `graphs`, `runs`, `towns`
  - A running world: `overview`, `console`, `telemetry`, `routes`,
    `connections`
  - Shipping it: `pipeline`, `playtests`, `valgrind`
  - The project itself: `modules`, `game`

  Two of those are replaced rather than simply gone: the ECS viewport by
  `SceneViewport` on the stage, and `ecs-forge` by `SceneInspector` in
  the right dock — the same job, drawn the reference's way. The owner's
  instruction covers the other forty-three: they are not re-homed as
  widgets, so a person who wants the crafting rules or the dungeon bakes
  has no way to them from this UI. **Every route behind them is
  untouched**, which is what makes bringing one back a UI decision
  rather than a rebuild.

  UI Kit is the one judgement call worth flagging. The reference fills
  it with a gallery of its own mock widgets, which has nothing behind
  it, and our nearest real thing — the HUD layout editor — is a module
  panel that `rootDir` forbids `apps/editor` from importing. So the
  workspace shows a `DockHint` that says what it was and where it went,
  rather than a gallery of components that do nothing.

  The measured consequence is that 110 files under `src/ui/`
  (≈20,000 lines) are no longer reachable from `main.tsx`, 171 files
  (≈27,000) counting the client-side models they pull in. Nothing was
  deleted in this slice: the list goes to the owner first, because a
  file that is unreachable today is a panel somebody may want back
  tomorrow, and deleting it in the same PR that unmounted it would make
  one decision look like two. `EP4` does the deletion.

EU1–EU5 are presentation over data we already hold. EU6 onward is new
capability and each needs its own PR with captures.

## 7. Proof

See the PR this note lands in: EU1, EU2 and EU3 built on real screens,
importing the existing panels and stores so behaviour cannot drift.

Four harnesses photograph them. The first three render components over
fixtures, running the editor's own Tailwind over the editor's own
`app.css` so the Material 3 side of a comparison is the shipped thing
and not an approximation; the fourth drives the real dev server,
because what the dock's regrouping claims can only be shown by the
running shell:

- `src/ui/forge/capture.mjs` — the inspector, before and after, over one
  fixture snapshot fed through the shipped `EcsInspector` view-model.
- `src/ui/forge/capture-shell.mjs` — the context bar as a still, and as a
  GIF. Each GIF frame is the real component reacting to a write to the
  real store (`setTool`, `editorSelection.select`, `playUiStore.set`),
  not a storyboard of mock states.
- `src/ui/forge/capture-shell.mjs` also shoots the profiler, over a
  fixture snapshot the panel's own budget arithmetic turns into every
  share and tone on screen.
- `src/ui/forge/capture-viewport.mjs` — the real `SceneView` over a tiny
  scene: a still per gizmo (translate, rotate, scale, and none under
  `select`) with the corner axis triad, and a GIF of the four. Needs a
  Chromium that gives WebGL; SwiftShader is enough, and the harness asks
  for it.

- `src/ui/forge/capture-shell.mjs` also shoots the systems list over the
  committed `content/graph/ecs-graph.json` itself, the integrations list,
  the outliner badges and the console.
- `src/ui/forge/capture-blender.mjs` — the live link with a model that
  actually arrived: there is no Blender in CI, so the harness pushes a
  committed test fixture through the real `/api/editor/blender/push`
  exactly as the add-on would, and everything after that — the host's
  checks, the write, the index, the panel's poll, the preview — is the
  shipped path.
- `src/ui/forge/capture-dock.mjs` — the **running** editor
  (`npm run dev --workspace apps/editor` first), one still per dock tab
  under the forge theme. It exits non-zero on a page error, because a
  screenshot of a shell that threw looks like proof and is not.

Set `CHROMIUM_PATH` where Playwright's own browser download is absent.
