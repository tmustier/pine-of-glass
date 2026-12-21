# Test design

Tests in this repo exist to catch three specific kinds of breakage, in order of real-world
likelihood. Anything that does not map to one of these failure modes does not get a test.

1. **Pi drift**: the extensions reach into Pi internals (prototype patching, duck-typed
   component detection, system-prompt regex parsing, `buildSessionContext`/`convertToLlm`
   imports). `pi update` can silently invalidate any of these assumptions. This is the #1
   failure mode and it is *not* catchable by conventional unit tests.
2. **Silent regression of subtle pure logic**: ANSI-aware truncation, SGR filtering, token
   formula constants, heuristic precedence, alignment layout. These encode hard-won
   behaviour (several were the subject of past fix commits) and a wrong answer renders as
   plausible-looking output, so a human won't notice.
3. **Render regressions**: alignment, row order, and labels in the family views.
   These change as a side effect of unrelated edits (e.g. the Total-row reorder) and are
   only verifiable today by eyeballing a live TUI.

## Public interfaces: what a test may touch

A test is a specification of a capability: it names what the extension does for a user
("enabling meantime makes `/pace` answer with the ledger"), drives it through the surface
a user or Pi would use, and asserts on what a user would see. A test that breaks on a
refactor with no behaviour change is a bug in the test.

1. **Extension behaviour goes through Pi's SDK.** `tests/harness/extension-host.ts`
   loads the default export with `DefaultResourceLoader` and `createAgentSession`, the
   same route Pi's own modes use, in a scratch project that owns cwd and HOME. Drive it
   with config files, `session.prompt("/command")` and `session.extensionRunner.emit`;
   observe the recorded notifications and widgets.
2. **Pure logic goes through the named exports of a domain module.** ANSI truncation,
   SGR filtering, token formulas, heuristic precedence and retention policy are contracts
   whose inputs and outputs are the specification (`extensions/_lib/*.ts`,
   `pi-cachemire/retention.ts`). Do not expose private helpers or split a module just to
   make something testable.
3. **Privates of `index.ts` are not a test surface.** Traceline's remaining legacy
   `internals` export may only shrink. Contextimate and Cachemire have none.

A good test names the capability in user terms, uses the smallest realistic fixture,
asserts on outputs and visible state rather than call order, and fails against the bug it
guards or a plausible mutation. Delete tests that cannot.

## Explicit non-goals

Deliberately **not** tested:

- **Pi's own renderer output.** `pi-traceline` reuses Pi's `renderCall` for the invocation
  text; golden-testing that text would couple us to Pi's visual grammar, which we *want* to
  drift with Pi. We only test our transformations of it (truncation, recolouring, suffix).
- **Patch mechanics against mocks of Pi internals.** A mock TUI would mirror our own
  assumptions and pass forever. The contract suite (below) tests the assumptions against
  the *real installed Pi* instead, which is strictly stronger.
- **Exact token counts against live providers in CI.** Cost, flake, auth. Live accuracy is
  what `scripts/contextimate/probe-live-prefix.mjs` and the issue-#8 checker are for, run
  manually. Tests assert formula *determinism* against frozen fixtures, not provider truth.
- **Styling coverage for its own sake.** No tests that assert specific ANSI colour codes
  except where colour encodes state (tool status) or where stripping/filtering is the
  function under test.

## Infrastructure

- **Runner:** `node:test` + `node:assert/strict`, native TypeScript type stripping
  (Node ≥ 22.6; this repo develops on 26). Lint fixture tests also use the pinned
  development toolchain; the shipped extensions still have no runtime dependencies.
- **Pi runtime:** the Pi packages (`pi-coding-agent`, `pi-tui`, `pi-ai`, `pi-agent-core`)
  are dev dependencies held by the lockfile, so `npm install` gives tests, `tsc --noEmit`
  and the smoke layer a real runtime. To check against the Pi you use, `npm run link-pi`
  (`scripts/dev/link-pi-runtime.sh`) replaces them with links to the globally installed
  npm package under `npm root --global`, not the `pi` launcher on PATH. Use the npm
  prefix where you installed Pi; shell wrappers and checkout-local binaries are ignored.
  `npm install` restores the locked versions, so rerun `npm run link-pi` afterward only
  if you want to test global Pi again. Linking Pi does not install the lint tooling;
  run `npm install` first. Pi 0.86.0 is the minimum
  supported version, so a `pi update` followed by `npm run link-pi && npm test` is the
  drift detector. `npm update` moves the lockfile to the latest Pi.
- **Testability route:** pure domain logic lives in importable domain modules; see
  "Public interfaces" above. Pi imports only each extension's default entry point, so
  named exports are runtime-inert.
- **Extension host:** see "Public interfaces" above. Its default recording UI has no
  chat container. Theme contracts supply Pi's live theme and native component tree,
  driving ledger commands through the SDK and observing their visible output.
  Anything that needs a real terminal goes to the smoke layer.
- **Scripts:** `npm run lint` (agent coding-standard and generated-doc drift checks),
  `npm run docs:cache` (regenerate Cachemire retention docs),
  `npm run typecheck`, `npm test` (unit + render + contract),
  `npm run check` (lint + typecheck + tests), and `npm run test:smoke`
  (tmux startup smoke, local-only).

Layout:

```
tests/
  harness/extension-host.ts          # Pi SDK session + recorded UI
  contract/*.test.ts                 # layer 1: Pi drift and lifecycle contracts
  contextimate/*.test.ts             # layer 2/3
  traceline/*.test.ts                # layer 2
  cachemire/*.test.ts                # layer 2/3
  meantime/*.test.ts                 # layer 2/3
  fixtures/                          # frozen system prompts, tool schemas, goldens
scripts/dev/link-pi-runtime.sh
```

## Layer 1: contract tests against the installed Pi (drift)

`tests/contract/*.test.ts` execute the installed Pi's message conversion, components,
provider adapters and extension lifecycle. They assert behaviour, not source text or
declaration spelling. Typechecking covers imported APIs; terminal smoke covers mounting,
editor restoration and keyboard routing.

| Assumption | Depended on by |
|---|---|
| `convertToLlm` preserves message roles, thinking blocks and tool calls | contextimate `scanSession` |
| A real Pi-built system prompt (constructed via Pi's own prompt assembly against a fixture project dir with an AGENTS.md and one skill) matches `PROJECT_INSTRUCTIONS_RE`, `AVAILABLE_SKILLS_RE`, `SKILL_RE`, and `getPromptRemainder` strips both blocks | contextimate section parsing; it silently renders wrong buckets if the prompt format drifts |
| `ToolExecutionComponent` (or successor) instances satisfy `isToolRow`: `render`, `setExpanded`, `toolName` in instance; prototype is patchable | traceline prototype patch |
| Pi exports `ToolExecutionComponent`, `AssistantMessageComponent` and `CustomMessageComponent`, and rows it adds after `session_start` render as trace rows on their first render | traceline patching Pi's row classes at session start (§9.12) |
| Pi's call renderers (built-in bash, read and write, and a padded `Box`/`Text` shell) wrap greedily and pad to width, so bounded renders that agree once trailing padding is removed match the 10,000-column render; lines too wide for every pair, and args with long space runs, take the wide render | traceline call capture |
| A successful silent built-in bash call returns exactly `(no output)` | traceline's terminal `gh pr merge` evidence rule |
| Native thinking toggles preserve assistant and family-line identities; native rebuilds trigger anchored-line restoration and retire missing anchors | shared chat-line persistence |
| Native theme invalidation recolours SDK-created cache/pace ledgers, clocks and pending tool rows while preserving facts and layout; Pi's identity-stable theme proxy supplies the new ink | shared styling and themed chat lines |
| On Pi versions with the system theme, palette, background-only and no-reply cases flow through the same semantic roles | terminal-derived family styling |
| Assistant message component satisfies `isAssistantRow`: `setHideThinkingBlock` fn + `hideThinkingBlock` boolean | traceline collapse-state source of truth |
| Pi's `app.thinking.toggle` handler is reachable through an editor's `actionHandlers` map in the TUI tree; running it hides reasoning, saves `hideThinkingBlock` and appends the status pair | traceline starting a session on the trace (§9.12) |
| `CustomMessageComponent` and `CustomEntryComponent` satisfy `isNoticeRow` (`render`, `setExpanded`, `message.customType`/`entry.customType`, no `toolName`), read `_expanded` as the flag `setExpanded()` writes, hold the extension renderer's component in `customComponent`, and their prototypes accept the render/mouse/setExpanded substitution | traceline notice rows (§9.16) |
| A collapsed `AssistantMessageComponent` skips empty thinking blocks, emits one label per adjacent thinking run, and keeps native spacers across tool and text boundaries | traceline grouped thinking previews |
| Real assistant thinking runs retain Pi's native `MouseRegion` and `thinkingVisibilityOverrides` behaviour after preview substitution: independent clicks, streaming rebuilds, Ctrl+T reset, links and drag selection | traceline reasoning preview clicks |
| SDK runtimes have distinct session managers, even for one session id; `hasUI` and `mode` distinguish delivery | shared session state |
| Compaction summaries bypass context and provider hooks | cachemire compaction state |
| Warm replays follow `cache_warming_decision`, reuse the conversation and can arrive after the next agent payload | shared request attribution |
| OpenAI request capture exposes retention fields and distinguishes append-only effort updates from ChatGPT sign-in's request-level effort | cachemire outgoing-policy evidence |
| Native OpenAI Completions accounts top-level `usage.cached_tokens` for Moonshot, Moonshot CN and Together, while preserving detailed-field precedence and cost accounting | cachemire provider usage accounting |
| `ExtensionAPI` exposes `getActiveTools()` ⊆ `getAllTools()` by name; `ToolInfo` has `name`, `description`, `parameters`, `sourceInfo{scope,source,origin,path}`, `promptGuidelines` | contextimate tools section |
| A real codemode run records `details.calls` (streamed) and `nestedCalls` (persisted, ids `<parent>/<n>`, typed arguments, `durationMs`, `error`), opens its result with `Script completed\nWall time N seconds\nOutput:\n`, prefixes capped output with `Warning: truncated output`, and emits nested `tool_execution_*` events with `parentToolCallId` and the full nested result | traceline composed rows |

Where instantiating real components is impractical, the contract test asserts on the
class/prototype from Pi's modules rather than a live TUI; that is still the real artifact,
not a mock. Anything requiring a live terminal goes to the smoke layer instead.

## Layer 2: pure-logic unit tests

### traceline

- **`middleTruncate` invariants** (property-style over a table of ANSI-laden inputs ×
  widths): result visible-width ≤ width; tail of the visible string is preserved verbatim
  (basename + `:range` survive); short input returned unchanged; no half-emitted SGR
  sequence (strip-then-rebuild round-trips); falls back to tail-truncation below
  `MIN_HEAD_COLS`.
- **`middleTruncate` tail cut**: output tests cover ANSI, links, tabs and complete wide,
  combining and emoji graphemes. Cut columns stay aligned, and a 200k-character ASCII
  line is not walked to its end. Tests do not carry a copy of the implementation.
- **`rawIndexAtVisibleIndex` / `rawIndexBeforeVisibleIndex`** against strings mixing SGR,
  OSC-8 links, and plain text; off-by-one here corrupts every truncated row.
- **`stripSgrBackgrounds` / `stripSgrForegrounds`**: parameterised over `38;2;r;g;b`,
  `38;5;n`, `48;…`, basic 30–37/90–97, mixed multi-param sequences (`\x1b[1;31;48;5;2m`);
  asserts non-colour params (bold) survive.
- **`fitOneLineAndSuffix`**: suffix right-aligned at exact width; ≥1 gap column; suffix
  wins when width is tiny; no overlap at any width (sweep widths 1..120 on one fixture).
- **Row grammar**: rendered rows preserve character counts, line ranges and home-relative
  paths through the renderer and shared domain APIs.
- **`toolStatus`**: result+`isError` → error; result+complete → success; partial/none →
  running.
- **Record evidence**: a successful terminal `gh pr merge <number>` may graduate from
  Pi's exact `(no output)` result; auto modes, status masks and later commands do not.
  Same-row state verification accepts bare or JSON `MERGED` state and matches the
  explicit merge and view targets.
- **Record vocabulary** (`vocabulary.test.ts`, design language §9.10): every entry
  carries examples of real output and the records it must yield, and an entry loads
  only when every example holds with the entry alone. A built-in that breaks its
  examples stops traceline loading, so every suite that imports it fails with the
  entry and example named. An entry needs an example that earns a record; near misses
  (dry runs, failures, announcements) belong beside it with `records: []`. Records that
  several entries state in one row are `record-vocabulary.test.ts` cases.
- **Vocabulary layers** (`vocabulary-layers.test.ts`, §9.10): hosted through the SDK
  with real config files, Pi's project trust and a second extension on Pi's event bus.
  The user's and the project's files and extension layers add, replace and turn off
  entries in their order; a replaced built-in loses its code; each problem is notified
  once with its layer.
- **Summaries** (`summaries.test.ts`, §9.15): hosted through the SDK with a scripted
  summary model registered through Pi's provider API, so every request is counted.
  Only the user's own file turns summaries on; a cut or wrapped command gets a `≈`
  gist under the row's first word once its result arrives and the record keeps its
  slot; a cut thinking preview shows its gist once the run is settled; a long gist
  wraps under its first word in muted words, never cut, and a reply's control
  characters never reach the terminal; requests batch, and batches go out together;
  gists are stored as session entries and a replay asks for nothing; a reply that
  answers nothing, or arrives after its session ended, changes nothing.
- **Composed calls** (`composed-calls.test.ts`, design language §9.14): a codemode row
  folds nested calls by tool with counts, one target per member, `✗N` for nested
  failures inside a completed script, `trimmed` ahead of the size cell, wall time from
  10s with the explaining member named; the revealed ledger lists every call in its
  tool's grammar with one duration edge; result sizes appear only from live nested
  events and never on a restored row; composed rows never fold as repetitions and stay
  inside the width budget. The contract `pi-composed-calls.test.ts` runs a real
  codemode script through the installed Pi's agent loop (a scripted provider issues the
  call; nothing leaves the process) and pins `details.calls`, `nestedCalls`, the script
  header, the truncation notice and the parent-tagged execution events.
- **Notice rows** (`pi-traceline-notice-rows.test.ts`, design language §9.16): the SDK
  host loads the same extension fixture as the notice smoke test, without Traceline
  internals. Real components test headline precedence, Markdown, summary metadata,
  renderer fallbacks, sizes, colours and block spacing. The fullscreen smoke covers
  replayed and live notices, mouse expansion, global toggles and reload.
- **Collapsed thinking previews**: three adjacent non-empty blocks and every non-empty
  line inside them append into one ` · `-separated display row; source paragraph breaks
  never add rows; empty thinking fragments do not consume labels or break adjacency;
  text, tools and other semantic content do; fallback labels, OSC marks, middle-truncated
  tail visibility and width bounds remain covered. Unchanged labels are not re-truncated
  on later frames, and a width change re-truncates them.

### contextimate

- **Heuristic resolution precedence** (`resolveHeuristic`): fallback < default profile <
  flat defaults < built-in model rule < config rules in order, later rules override
  earlier. `parseContextimateConfig` drops non-positive JSON denominators before
  resolution; `cleanDenominator` remains the defensive pure boundary for direct patches.
  This is user-configurable surface; precedence bugs misprice every row.
- **Built-in rule matching**: boundary tables map explicit model IDs to measured
  families and leave dynamic or unverified aliases on the fallback. Separate cases pin
  Claude family boundaries and tool payload routing by provider and API.
- **Tool payload shaping**: for one frozen `ToolSummary` fixture, the exact JSON emitted
  per shape (`anthropic`, `openai-responses`, `openai-chat`, `bedrock`, `raw-schema`),
  the *aggregated* gemini `functionDeclarations` form, and the unknown-shape fallback to
  the OpenAI Responses payload.
  The SDK-hosted `contextReport` test checks per-tool and aggregate counts for the
  Anthropic payload and OpenAI render, including the latter's block overhead.
- **OpenAI tool render** (`estimateOpenAIFunctionToolTokens`): four Pi built-in tools, two
  small tools and seven structure-heavy probes with provider-measured counts
  (`tests/fixtures/openai-codex-tool-counts.json`). Each tool must land within 15% and the
  total within 2%.
- **System-prompt parsing**: fixture prompt with two `<project_instructions>` blocks, an
  `<available_skills>` list with XML entities (`&amp;`, `&apos;`) → correct section split,
  unescaped names, wrapper-chars math (`content − Σ skill chars ≥ 0`); prompt *without*
  skills/context blocks degrades to a single system section.
- **Session estimate math** (`estimateSnapshotSession`): with `contextUsage` → totalSource
  `"pi"`, `unattributed = total − tools − messages − uncovered thinking summaries −
  exact retained reasoning` clamped ≥ 0; without → heuristic fallback. The session walk
  sums provider-reported `usage.reasoning`, including zero, on documented Anthropic and
  OpenAI Responses retention paths under Pi's exact provider/API/model identity. Boundary
  fixtures pin Anthropic's keep-all families, OpenAI's all-turns and current-turn defaults,
  cross-model summary conversion, relays, missing breakdowns, and trailing local estimates
  including excluded bash messages. The exact prompt total, including cache reads and
  writes, rejects impossible history. Summary text and opaque signatures never become
  estimated reasoning.
- **Token label alignment** (`tokenLabelLayout`/`estimatedTokenField`/`exactTokenLabel`):
  for value sets spanning <1k/≥1k/≥100k, all emitted fields share one visible width and
  `~`/exact variants align; this is the invariant behind the recent column-alignment commits.
- **Request-only additions** (`request-messages.test.ts`): separate SDK-loaded injector and
  Contextimate extensions exercise both context hooks and native OpenAI/Anthropic payload
  reconciliation. Tests cover saved custom messages, changing and disappearing injections,
  tool rounds, measurement gates, serialized replay, branch selection, compaction and the
  aligned row at 48, 80 and 120 columns. `request-text.test.ts` covers duplicate text,
  excluded system/tool fields, unsupported edits and unknown payloads. Live acceptance uses
  an approved model and verifies the actual tool result and outgoing request separately.
- **Snapshot signature**: identical inputs → identical signature; changing the active tool
  set, model, config, or session chars each changes it (render-cache invalidation).

### cachemire

- **Model-switch currency**: target forecasts never classify provider usage against an
  old-model token count or rescale a target estimate from a source-model bill.
  Switch-back warmth requires exact provider, API and model identity plus an active TTL
  or minimum. Unknown retention makes no warmth claim, and compaction invalidates prior
  warmth.
- **Stable model-switch forecast**: tests pin the target-family estimate from canonical
  system, tools and history. An event test proves that the outgoing payload does not
  replace that estimate. The [forecast probe](../scripts/cachemire/README.md) records
  aggregate estimates and exact usage without prompt content.
- **Retention evidence**: `retention.ts` drives runtime resolution and generated policy
  docs. `retention-evidence.test.ts` pins routes and boundaries; clock tests pin visible
  wording; `pi-cache-retention-seams.test.ts` covers installed Pi routes. `npm run lint`
  rejects stale generated blocks.
- **Provider response normalization**: native Pi contracts replay SSE usage fixtures
  and check field precedence, explicit zero counts, token totals and cost.
- **Restored freshness**: persisted lineage uses the parent entry timestamp as its
  request anchor and response time only as fallback. Model-level registry policies can
  resolve after restore; request-only evidence stays unknown because the outgoing payload
  was not persisted.

### meantime

- **Segment and resolution arithmetic**: the bare stream start does not set TTFT;
  thinking, text and tool-argument events open the right spans; silent reasoning omits
  a resolved rate because its generation start is not observable.
- **Tool interval union**: parallel intervals count once, harness gaps do not count as
  live or resolved tool time, and harness duration is only attached when a next request
  supplies an end boundary.
- **Per-model baselines and calibration**: medians filter on provider-qualified model
  identity and need the configured sample floor. Live thinking has no rate; writing
  calibration skips calls without a usable reasoning split.
- **Session totals and config parsing**: open idle time contributes to idle, active is
  the watched span minus idle, and malformed boundary values are ignored.
- **Opt-in through config**: a project without
  `.pi/pi-meantime.json` has no `/pace` and no widget; `enabled: true` answers `/pace`
  with the ledger and shows the waiting clock once a provider request is in flight;
  `widget: false` keeps `/pace` and suppresses the widget.

## Layer 3: render goldens

`tests/contextimate/render-golden.test.ts` builds one synthetic `PrefixSnapshot` (fixture:
2 context files, 3 skills, 4 tools incl. one inactive, session breakdown + contextUsage)
with a stub `Theme` whose styles emit distinguishable plain markers, renders
`renderSummary` / `renderCompact` / `renderExpanded` at widths 80 and 120, strips ANSI,
and compares against checked-in golden files (`tests/fixtures/goldens/*.txt`).

- Catches: row order (e.g. Total-below-subtotals), label/caveat wording, alignment,
  truncation at narrow width.
- Update procedure: regenerate with `UPDATE_GOLDENS=1 npm test`, review the diff in the
  PR like any code change. The golden diff *is* the review surface for issues #9's relabel.
- Traceline gets a narrow golden: `oneLine()` output (ANSI stripped) for a table of
  synthetic comps (read with range, bash with `cd …`, MCP tool, error status, missing
  renderer fallback) and one three-block collapsed thinking run at width 80; this pins
  the row grammar without touching Pi's renderer. The stand-ins preserve causal runtime
  invariants: native renderer text derives
  from the same arguments, following tool rows have matching assistant `toolCall` blocks,
  and write results follow a pre-execution snapshot. The contract suite separately proves
  that the duck types match real Pi.
- Cachemire gets one combined golden (`tests/cachemire/goldens.test.ts` →
  `cachemire-lines.txt`): the `/cache` ledger panel over a cold/hit/partial/miss
  session plus every one-line `◍` surface (clock states, break notices, resolutions,
  and the turn summary), pinning wording, glyphs, and fact order (colour excluded as
  everywhere).
- Meantime gets one combined golden (`tests/meantime/goldens.test.ts` →
  `meantime-lines.txt`): every widget phase, both anomaly notices, and the `/pace`
  ledger with aligned columns, notes, totals and the active/idle share bar. A focused
  render test separately pins provider-qualified model transitions.

## Layer 4: startup smoke (tmux, local-only)

`npm run test:smoke` launches the Pi runtime in `node_modules` (locked, or linked by
`npm run link-pi`) in isolated tmux sessions with no model call required. The harness
invokes that CLI directly: an isolated fixture `HOME` must not change how a user shell
wrapper locates Node or Pi itself.

- `test:smoke:traceline` resumes a crafted session with adjacent collapsed thinking
  blocks, standalone strong-emphasis summary paragraphs, and empty or whitespace-only
  fragments interleaved. It requires the whole run to render on exactly one preview row,
  with the newest fragment visible after width fitting, then proves Pi still handles
  `/quit`. A 45-second hard watchdog kills only the uniquely launched fixture process
  if rendering blocks, so the regression cannot leave a hot orphan behind.
- `test:smoke:click` exercises tool and reasoning clicks in fullscreen Pi through raw
  mouse input: independent expansion, tool aggregate reveal/refold, native collapse,
  Drill isolation, global toggles, resize and reload.
- `test:smoke:nested` runs a headless Pi SDK session that loads Traceline inside the
  interactive process, the way a subagent child does, then proves the rails survive it
  and Ctrl+T twice still restores them without Pi's status line.
- The full startup smoke checks that the `[Contextimate]` block renders, that
  `/contextimate compact` and `expanded` change the rendered mode line, and that `/reload`
  keeps exactly one block. Its project config explicitly enables Meantime, proving the
  public opt-in path; it then proves `/cache` and `/pace` render through the real TUI and
  both remain in place across the Ctrl+T visibility update.
- Both exit non-zero on assertion failure so they can gate publishes. They do not run in
  CI because they need a TTY and an installed Pi. A "live turn" variant (real model, one
  bash call, assert a trace line appears and Ctrl+T restores native rows) stays a
  documented manual step in the publish checklist, not a script dependency on provider
  auth.

## Scoped render cache

Run `node --expose-gc scripts/dev/bench-trace-cache.ts` for isolated component timings
and deterministic capture-count checks. It makes no model calls. Timings are
observations, not CI thresholds or end-to-end TUI latency measurements.

## What "passing" means

`npm test` green on a machine with the current Pi installed means: our assumptions about
Pi still hold (layer 1), our logic still computes what it computed when last verified
against live providers (layer 2), and the views render what a human last approved
(layer 3). It does **not** mean live-provider token accuracy; that claim only comes from
the manual probes, and the docs/READMEs must keep saying so.
