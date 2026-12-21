# The pine-of-glass design language

One visual grammar for the extension family: `pi-contextimate`, `pi-traceline`,
`pi-cachemire`, `pi-meantime`, and anything added later. This document is the contract and
`extensions/_lib` is its implementation. When a renderer and this document disagree,
one of them is wrong: decide which, then fix it.

This document states the current rules only. The reasoning behind each rule lives in
code comments next to its implementation; the history lives in git and the changelog.
Code and tests cite sections here as `§N` or `§N.M`.

## The family

The extensions answer adjacent questions about the same agent loop:

| | granularity | currency | question |
|---|---|---|---|
| contextimate | static prefix | estimated tokens | what am I carrying? |
| traceline | per tool call | exact chars | what did tools do? |
| cachemire | per model call or turn | exact provider tokens and dollars (estimated across a model switch) | what did the loop cost, and why? |
| meantime | per stream segment | exact wall-clock ms | what happened in the meantime? |

They should read as one instrument panel, not four apps that happen to share a repo.

## Principles

1. Skimmable first, auditable second. Optimise every surface for the half-second
   glance. State methodology, provenance and caveats once, in a dim place, never
   per row.
2. Quantities carry the eye. Right-align or column-align counts, in one number
   grammar, so magnitude compares down a column without reading.
3. Severity is colour, identity is glyph, content is neutral. Status lives in the
   one-character marker that opens a line. Body text stays in the neutral ink ramp.
   A wall of family output should look calm until something is wrong or big.
4. Honest tense and honest certainty. Estimates wear `~`; provider-reported numbers
   do not. In-flight statements are progressive with estimates; resolved statements
   are past tense with exacts. Match wording strength to evidence strength.
5. The theme owns the ink. All colour flows through `_lib/style.ts`, which derives
   from the active pi theme. No raw ANSI colour constants in extension code. Family
   identity comes from glyphs and layout, not from a brand colour.
6. Silence when healthy. A line appears when it informs a decision or flags an
   anomaly. No ambient chrome. Cache and tempo clocks keep their widget positions
   while active: each mounts once per session, redraws its content in place, and
   renders no line when silent. A ticking clock must not reorder its neighbour.

## 1. Glyphs

Every family-rendered line opens with a one-character marker in the 2-space gutter.
The marker identifies the kind of line. Its colour carries status. The body stays
neutral.

| glyph | meaning | used by |
|---|---|---|
| `›` | a tool action (one trace row) | traceline |
| `◍` | a loop-economics fact (clock, notice, ledger line) | cachemire, meantime |
| `▸` | an expandable or summarizable section header | contextimate (all modes) |
| `▏` | tool-block rail: the dim left edge of a run of trace rows | traceline |

The status scale is shared family vocabulary:

| glyph | meaning |
|---|---|
| `○` | cold / empty |
| `●` | hit / full |
| `◑` | partial |
| `◌` | miss / broken |

Auxiliary marks always render dim: `…` (truncation), `↵` (flattened newline),
`·` (U+00B7, the only inline fact separator).

Rules:

- one glyph per line, in the gutter, never inline mid-sentence
- the rail is block chrome, not a line kind: always dim, always the first visible
  mark of an indented trace block (§9.1), never a status carrier. A railed line
  still carries exactly one kind-glyph (`  ▏ › body`)
- new line kinds reuse an existing glyph when the kind matches; a new glyph is a
  design decision recorded here first. Meantime's tempo lines reuse `◍` under this
  rule: a where-did-the-time-go fact is a loop-economics fact in the time currency,
  spoken in the same instrument-panel voice as cachemire's clock and notices

## 2. Ink

Four levels, mapped to pi theme roles. Assign every piece of text a level on
purpose.

| level | role | carries | theme source |
|---|---|---|---|
| L0 | discriminator | verb or tool name, basename, bash head command, totals, panel brand | `text` + bold; brands and totals `accent` |
| L1 | content | operative values | `text` |
| L2 | secondary identity | descriptions, field types | `muted` |
| L3 | apparatus | methodology, directories, bash argument text, plumbing (`&&`, `2>/dev/null`), markers, units, causes | `dim` |

Status and severity tones apply to glyphs, quantity suffixes and native tool
metadata such as read `:line-range` spans. They never tint body prose.

| tone | meaning | theme source |
|---|---|---|
| success | completed / hit / fresh | `success` |
| warning | fading / closing / large / partial | `warning` |
| error | failed / broken / huge | `error` |
| running | in flight | `accent`; glyph and position distinguish active status from panel branding |

A verb is L0 neutral bold and the `›` bullet alone carries success or running.
The exceptions are failure, which tints the row's discriminators (§9.2), and
record and check facts, which state real events rather than ambient status
(§9.10, §9.10.1).

The test of a good ink assignment is to squint. Only L0 and non-dim severity tones
should survive. If a wall of tool rows survives the squint at the same brightness
as assistant prose, the hierarchy is wrong.

## 3. Colour

- all ink goes through `_lib/style.ts`. No `\x1b[32m`, no hardcoded RGB in
  extension files. `style.ts` resolves tones against the live `Theme`, so light
  terminals and custom themes work
- the family accent is `theme.fg("accent")`. Use it sparingly: panel brands,
  highlighted token figures, total rows, the filled part of proportion bars, and
  in-flight status markers or tempo clocks.
  Recognizability comes from the glyph and layout grammar, which survives any theme
- Pi owns terminal palette detection and contrast adjustment. Family renderers use
  semantic roles from the selected theme, including `system`, without querying the
  terminal or generating a separate palette
- stored chat lines, ledgers and clocks retain their content, not their ink. Theme
  invalidation rebuilds styling from the current theme without changing historical
  facts or moving mounted widgets
- family renderers do not synthesize backgrounds; trace rows are unbanded
- components that render before a `Theme` handle exists may use the raw fallbacks
  in `style.ts`; everything rendered after `session_start` has `ctx.ui.theme` and
  must use it

## 4. Numbers

One formatter family in `_lib/fmt.ts`, used by everyone.

| quantity | format | examples |
|---|---|---|
| counts | fixed k-unit, one decimal (`0.0k` to `999.9k`); one-decimal M at 1M and above | `0.1k`, `52.3k`, `9.1M` |
| chars | count + ` ch` (`formatChars`) | `0.4k ch`, `35.2k ch` |
| tokens, estimated | `~` + count + ` tokens` (the unit word may drop in columns) | `~0.1k tokens`, `~14.2k tokens` |
| tokens, provider-reported | count, no `~` | `64.1k tokens` |
| money | `$` two decimals (three below $0.10, where the third digit is significant); `~` when projected | `$0.052`, `$17.03`, `~$2.67` |
| duration | compact mixed units, no spaces | `14s`, `4m30s`, `9h50m` |
| latency, sub-10s | one-decimal seconds; the decimal is significant at first-token scale | `1.9s`, `9.6s` |
| rate | integer + ` tok/s`; `~` when estimated from streamed chars, none when derived from provider usage | `~55 tok/s`, `48 tok/s` |
| share | integer percent in parens; one decimal only for context-window usage | `(97%)`, `32.2% / 200k ctx` |

Rules:

- one unit everywhere. Counts never switch between raw integers and k-units:
  `0.1k ch` and `35.2k ch` compare at a glance; `133 ch` and `35.2k ch` do not.
  `0.0k` is acceptable noise; mixed units are not. M is the only step-up, at 1M
  and above, where k becomes unreadable (`9.1M`, not `9100.0k`)
- the `~` is semantic, not stylistic: estimated wears it, provider-reported does
  not. Never add it for symmetry or drop it to save a column
- bare counts (no unit) are allowed only directly after a labelled verb where the
  unit is unambiguous: `read 150.3k · wrote 1.8k`

## 5. Layout

- gutter: 2 spaces, the glyph, 1 space, the body
- quantities sit right: a right-aligned dim suffix with a gap of at least 2 spaces,
  or a column-aligned field. Never woven mid-sentence when the line is a row in a
  list
- inline facts are `·`-separated, in the order: what happened · how big · share ·
  cost · cause. Cause comes last and renders dim
- methodology appears once per panel: a dim line under the panel header, never on
  data rows. Data rows carry at most a raw size in parens: `(9.2k ch)`
- provenance is not methodology: a row whose count is measured rather than estimated
  says so in its detail, `(52.3k ch · measured)` or `(52.3k ch · 78% measured)`, and a
  measured total keeps its estimated parts visible, `(measured · rows ~0.5k)`
- blank lines: one before a group, none within it
- narrow terminals squeeze padding before they break a column: a label column gives
  up its spare width down to the widest label, and a row that still overflows hangs
  its dim detail under the quantity column rather than wrapping to column 0
- tildify home paths; middle-truncate long lines, protecting the tail
- ink survives the cut: `middleTruncate` replays the active SGR state after the
  ellipsis, so a cut inside a styled span never leaves the tail in default ink

## 6. Severity

Anomaly thresholds tint the quantity suffix or the glyph, never the body:

- tool result size (traceline): dim below 10k ch, warning from 10k ch, error from
  50k ch. Thresholds live in `style.ts`, overridable through the family config
  convention (`~/.pi/agent/pi-<name>.json`, `<cwd>/.pi/pi-<name>.json`)
- cache materiality (cachemire): notices only above $0.05 or 20k re-written
  tokens; silence when healthy. Retention values come from the typed policy registry,
  not this visual specification. A contract warning appears only during its final
  `min(5m, 20%)` and remains visible after expiry until the next provider call resolves
  the state. A minimum stays hidden until its boundary, then shows an unknown cache
  state. An exact switch-back within an active minimum may say the cache could still be
  warm. A maximum appears only once reached, with no warmth claim or advance warning.
  A bounded window combines both rules: warm before its minimum, unknown between its
  bounds, and stale at its maximum. Routes with unknown retention stay silent
- severity colour is reserved for exceeded thresholds and real states. Nothing is
  tinted for visual interest

## 7. Wording

- tense: in-flight statements are progressive with `~`
  (`cache breaking · re-writing ~138.2k`); resolved statements are past tense with
  exacts (`cache broke · re-wrote 138.2k`)
- a resolved post-compaction notice compares provider-exact cache reads with the last
  normal agent prompt before compaction: `cache after compaction · reused 34.9k of the
  last pre-compaction 72.5k prompt (48%) · processed 39.1k uncached`. The share uses that
  earlier prompt as its denominator. `reused` means the provider read an unchanged
  prefix from that earlier cache lineage; it does not mean the compaction summary used
  that prefix or retained that many semantic conversation tokens. The uncached count is
  ordinary input plus explicit cache-write input: everything in the new prompt that was
  not a cache read. It therefore carries no share. If the model also changed,
  withhold the prior count and share rather than compare tokenizers
- after tree navigation, the cache baseline follows the selected branch, not the
  abandoned leaf. Use the last provider-billed prompt on the selected path as a
  comparison baseline. It is not the whole next prompt, which includes new suffix
  content. A later request refreshes that baseline only when session ancestry and its
  provider, model, cache evidence and payload fingerprint prove compatibility. A hot
  reload carries live fingerprints onto the same persisted provider calls, so a tool or
  system-prefix change made by the reload remains observable. The intentional suffix
  divergence is ordinary prefix growth; withhold its estimate until provider usage makes
  the new request exact
- a model switch re-prices the conversation and makes the last model's cache entry
  ineligible, but says nothing about the target model's cache state. The clock says
  `model switched · previous prefix not reusable · next prompt ~32.4k tokens to
  anthropic (est)`. The headline is the estimate of canonical history in the target
  model's currency. It remains stable through the send while the provider payload
  supplies cache evidence. The next user message or a gateway rewrite can change the
  exact result. The estimate is never rescaled from a source-model bill: token density
  is not transferable across tokenizers, and the source bill may describe an earlier
  request.
  Switch-back warmth anchors require exact provider, API and model identity plus an
  active TTL or minimum, including the minimum phase of a bounded window. Unknown
  retention, including the middle of a bounded window, makes no warmth claim. The
  send-time notice keeps the grammar in progressive tense without predicting a cache
  miss: `sending ~32.4k prompt tokens to anthropic (est) · cache read unknown · cause:
  model switched openai-codex/gpt-5.6-sol → anthropic/claude-fable-5`; gateway routes use
  `(rough est · gateway route)`. The resolved line stays past tense and provider-exact
  (`cache broke · re-wrote 28.2k …`). Resolution
  obeys the same currency rule: the pre-switch expectation is denominated in the
  old model's tokenizer, so a switched call is classified and rendered against its
  own billed prompt only. A switched send that lands warm (a twin session's
  identical prefix, or the model's own surviving entry) reads `cache held · read
  28.2k (100% of prompt) · the new model already had the prefix cached`, never
  `read 28.2k of 20.6k expected`, which composes two currencies into an impossible
  137% claim
- certainty ladder: an observed contract supports definite expiry wording. A minimum
  blocks stale wording until it ends, then changes to an unknown state. A maximum
  supports definite wording only after it is reached. A bounded window follows both
  boundaries without treating its middle as warm or stale. Unknown retention stays silent.
  Never infer eviction, routing, replica identity or cache entry identity from provider
  usage
- status one-liners are lowercase; Title Case only for panel headers and row labels
- Pi cache warming is a background provider call, not an agent-loop call. Cachemire
  accepts request fingerprints only after Pi's `context` event, so a warming replay
  cannot replace the pending user-call evidence or create an in-flight notice. A
  persisted warm usage entry still belongs in `/cache`: its event cell starts
  `warm ·`, its provider-reported tokens and cost count in the totals, and it refreshes
  the cache clock when Cachemire next observes the entry. Warm calls stay out of turn
  summaries because the user did not initiate another loop step
- state causes from observed evidence (payload diffs, usage), never inference,
  and say `unknown` when unknown. A thinking-effort change is a cause only when
  the active model and wire protocol make it cache-key material. Direct Anthropic
  Claude Fable 5.1 and models declaring Pi's mid-conversation effort capability
  keep the prior prefix warm, so the keystroke alone must not produce a stale clock
  or break notice. Enabling or disabling thinking remains a distinct mutation.
  GPT-6 Astra is neutral only when the request appends an OpenAI `configuration_update`
  while leaving request-level effort unchanged; a changed request-level effort remains
  a cache mutation
- the bill outranks the payload. Cachemire reads a request at its own hook position;
  a later-loaded extension or an extension-registered provider may transform it
  afterwards, so the payload Cachemire saw is not proof of what reached the wire.
  Once an effort-to-effort change on a route has been billed, that verdict decides
  the route's expectation for the rest of the process: a hit on an effort the route
  has never billed before silences the stale clock and the in-flight claim for later
  changes on the exact provider, API and model; a miss the payload attributed to
  thinking, while the previous window still promised a warm entry, reinstates them.
  A hit on an effort billed earlier proves nothing: providers keep an entry per
  effort, and a return within retention reads that entry back. A miss after the
  window stopped vouching (a reached TTL, a passed minimum, any maximum or unknown)
  proves nothing either: eviction explains it as well. Measure the change from the
  level the active path's last call was billed at, and count the efforts that path
  billed, on every path change, since Pi restores neither on a branch switch. The
  first hit that contradicts an expected break says so once (`cache held · … ·
  effort low → high kept the prefix warm on this route`); an expected hit earns no
  line. Evidence never softens an on/off toggle, and the wire change is always
  named when a miss follows, even where the contract withheld it from the cache-key
  diff, so nothing is learned silently

## 8. Panels

Panels are multi-line surfaces with a top: contextimate's estimator, cachemire's
`/cache` ledger. They share one header form:

```
[Contextimate] summary → compact → expanded
  ctrl+o: cycle view · model anthropic/claude-opus-4-8 · counts ch ÷ 2.6 (Claude 4.7+ heuristic)
```

- line 1: the extension name in bold accent, plus mode pips when the panel has
  modes (active mode accent-bold, others dim, `→` dim). Panels brand with the
  extension name (`[Contextimate]`, `[Cachemire]`), not a descriptive title;
  description belongs in the hint line
- line 2: a dim hint line carrying the keybinding, scope or profile, and the
  panel's methodology, once

Where a total has a meaningful budget (the context window), show share: a percent
column and/or one stacked bar. Bars use `█`/`▒`: accent for the carried part, dim
for free.

```
  Total request   64.1k tokens (32.2% / 200k ctx)
  ████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒  harness 14k · session 50k · free 136k
```

A panel ends with one blank line, so the next chat block never abuts it. This is
§5's "one blank before a group", supplied by the panel because pi does not.

A residual is an accounting gap, not a diagnosis. Contextimate calls it
`Unattributed`, never `reasoning`, and labels it `(accounting gap)`. Provider-reported
reasoning retained by the response anchoring Pi's total gets an exact `Reasoning
context` row, including a reported zero. Exact counts accumulate only across history
matching the active provider, API and model when that route preserves prior thinking.
Returning to an earlier model can resume its matching history; current-turn policies stop
at the user boundary. Historical reasoning must fit inside the exact reported prompt total
across input, cache reads and cache writes. Provider-generated summaries
not covered by exact retained reasoning get a separate estimated `Thinking summaries`
row; opaque signatures are never sized as reasoning.
Request-local conversation additions observed through Pi's `context_with_system` event
get a separate estimated `Request-only` row, after `Messages`, with their character count
and `(not saved)` label. The row describes only the request behind the latest trusted
provider usage, not the sum of earlier injections. Saved custom messages remain in
`Messages` and are never counted twice. Counts, not message text, are saved as non-context
session metadata so reload and branch selection retain the attribution.

The observer sees every `context` transformation and preceding `context_with_system`
transformations. Native OpenAI Responses (including Codex) and Anthropic text additions
are reconciled against the outgoing payload, after all `context_with_system` handlers.
Other wire formats and requests containing images retain only the hook observation. Later provider-payload rewrites,
unobserved non-text changes and non-additive conversation edits are not claimed as
measured additions. Observed conversation changes disable harness measurement and
tool-growth measurement where they could contaminate them.

The remaining gap can still include prefix-estimation error, provider overhead, images,
opaque replay carriers, unobserved transformations and reasoning when no breakdown was reported. If Pi's context
total includes local estimates for messages after the last provider usage, the total
keeps its `~`.

In expanded audit views:

- a tool entry renders its name L0 bold with provenance beside it, dim and short:
  `scope · path` (tildified; builtins collapse to the single word `builtin`). The
  defining path is the audit trail; origin URLs and package refs add nothing
- parameter name, type and required columns align across the whole block, so the
  section reads as one table rather than a stack of ragged mini-tables

## 9. Trace rows

Traceline collapses each tool call to one line. These rules make a run of those
lines read as one calm block: dim apparatus, bold discriminators, status accents.
Nothing in a trace row shares ink with assistant prose. The full invocation and
output stay one zoom away (§9.12).

The same rows can be drawn outside the transcript, from a saved session's calls
(traceline's `render.ts`), for example on a parked session's card. There nothing
can be clicked or zoomed, so ledgers stay folded (§9.14), and a caller may keep
every row to one line: a long command then fits by command (§9.8) rather than
wrapping.

A row carries only colour (SGR) and links (OSC 8) to the terminal. Tool arguments
and results are session text, which can hold escape sequences: a path that sets
the window title, a command that clears the screen. Every row line, and every
text line of the peek pager (§9.13), passes through one filter that keeps those
two and drops every other escape sequence and control character, whichever
renderer drew the line.

### 9.1 The block

- every trace row opens with the dim `▏` rail, and consecutive rows fuse into one
  visible block. Visible prose breaks a block, and so does a collapsed thinking
  preview; invisible connectors do not
- the block nests: 2 spaces, the rail, a space, then the standard glyph gutter
  (`  ▏ › body`, six visible columns). The margin belongs to narrative; tool
  machinery indents beneath the line that motivated it
- the right edge mirrors the left: rows render into a 2-column right inset, and
  the body-to-suffix gap is at least 2 spaces, so the suffix column never touches
  the terminal edge
- one blank line before a group; a row sits tight under the collapsed `Thinking…`
  line that motivated it, so each thought-action couplet reads as one unit

### 9.2 Status

- the `›` bullet alone carries success or running. Verbs render neutral bold, so
  healthy columns are never green
- a failed row tints its whole discriminator set (verb, bash heads, basename) in
  error ink, still bold. Supporting text stays dim; healthy rows are untouched

#### 9.2.1 Failure facts

Red ink says that a call failed; it does not say why, and "why" is the one thing a
reader wants from a failed row before deciding whether to expand it. So a failed row
carries a failure fact in its suffix, ahead of the size cell, in error ink, the way a
composed row carries `trimmed` (§9.14): `$ rg TODO src/   no matches · 0.0k ch`.
It is a suffix fact, not a headline: records and checks (§9.10) are outcomes of a
command that ran; a failure is the fate of the call, and fates sit with the other
facts about the result. The fact is read from the result the model received, never
invented:

- bash: pi closes a failed result with a status line, and the fact restates it in
  the §4 grammar: `exit 1`, `timeout 30s`, `aborted`. A single-command `rg`/`grep`
  that exited 1 reads `no matches`, because both tools document that code as
  "nothing found": a red bullet alone makes a fruitless search look like a crash
- a composed call (§9.14): the first line after pi's `Script error:` label, which
  is the thrown error's own first line (`Error: ENOENT…`, `ReferenceError: x is not
  defined`). The error class is enough to tell a script that broke from a nested
  call that failed inside a sound script; `Script timed out` reads `timeout`
- any other tool: the last non-empty line of its error text. Diagnostics end with
  their diagnosis (`: No such file or directory`, `: command not found`), so the
  last line beats the first
- a free-text fact middle-truncates to 40 columns or a third of the row, whichever
  is less (agent default, not a user rule: 2026-10-20), §9.10's share: the suffix
  column is block-wide, so one verbose error must not push every neighbour's body
  aside. The parsed bash and script facts are already short
- the fact takes the size cell's place below warning severity (§6), exactly as a
  record does (§9.10): a failure's result is diagnostic text about the event, not
  pulled context, and `exit 1 · 0.0k ch` says nothing `exit 1` did not. An error
  output that balloons re-earns the cell. The fact itself never lights the block's
  size column
- a bash row that exited 0 while its output reports a failed check (§9.10.1)
  wears a warning bullet. Pipelines such as `npm test | tail -5` return the
  filter's exit code, so success at the tool level is not success of the check

### 9.3 Bash ink

Bash rows speak the same grammar as path rows:

- the bold `$` anchors the row at L0
- head command words render bold, like basenames: `$ rm`, `$ npm`, `$ python3`
  scan like `read file.ts`
- everything else (arguments, connectors, redirects, marks) sits at the one dim
  supporting grey shared with directories and size suffixes. There is exactly one
  supporting grey; a second "slightly different" grey reads as inconsistency, not
  hierarchy
- bold is the trace row's white: plain prose-weight text never appears inside a
  trace row
- multiline commands flatten into the one line, with a dim `↵` marking each
  original break; the boilerplate `(timeout Ns)` suffix drops
- fallback rows (tools without a renderer) dim their argument text the same way

### 9.4 Crowns

A crown is the bold head word of one command inside a bash row. The crown rules
are validated against a corpus of 51k real invocations
(`scripts/dev/bash-corpus/`), not intuition:

- every command gets a head candidate: `&&`, `||`, `;` (attached or
  space-delimited) and flattened `↵` breaks each start a new command whose first
  non-assignment token is its head
- assignments crown the command inside `$()` or backticks, including mid-value
  substitutions: `PR_URL=$(gh pr create …)` crowns `gh`, and
  `LOG=/tmp/run-$(date +%s).log` crowns `date`. Single-quoted values, arithmetic
  and file reads (`$(< file)`) add no crown
- wrapping keeps leading assignments with their command (§9.8). Cutting drops
  separate assignments (`FOO=1 npm test` becomes `npm test…`) but keeps the shell
  word containing the head (`PR_URL=$(gh`), so a retained `)` has its opening
- pipes and redirects continue a command: `| head -240` is a filter and stays
  dim. Brightening a single "operative segment" was considered and rejected: a
  pipeline tail is as often a filter as the point
- sequencing reads the shell, not the spacing: the head hunt tracks quote state,
  so a sequencer or `↵` inside an open quote is data. `python3 -c '…'` crowns
  `python3` once and nothing inside the string
- heredoc bodies are inert: no heads, no quote tracking, so an unbalanced
  apostrophe in heredoc prose cannot silence the commands after the terminator
- a head must carry a word character: a lone quote, `[` or `{` is shell
  apparatus. It renders dim and consumes the head slot, so a following filter
  cannot inherit the crown. After a `↵`, a flag token is a continuation and
  consumes the slot the same way, while a block keyword (`do`, `then`, `else`,
  `fi`, and kin) passes the crown through to the real head that follows. The
  miss is deliberately conservative: under-brightening is the family's bias
- the crown is rationed to commands that inform. Two vocabularies demote:
  preambles (`cd`, `set`, `mktemp`) provide context, and
  plumbing (`echo`, `true`, `false`, `printf`, `exit`) is flow-control glue
  (`|| true`, `&& echo done`). A preamble or plumbing head renders headless
  whenever any real command in the row wears a crown; selection is row-global,
  not left-to-right. A row that is nothing but preamble and plumbing keeps its
  first operative head (plumbing before preamble), so no row goes dark.
  Classification reads through parentheses, so a subshell edge cannot smuggle
  glue past the vocabulary
- dim is not enough: a demoted preamble still spends width, and the shared
  truncation budget (§9.8) then eats the real command behind boilerplate that
  carries no signal (`set -euo pipefail ↵ cd <dir> ↵` alone runs two-thirds of a
  row). So a row's *leading preamble run* (the opening sequence of situating
  segments, `set -…` hygiene, `cd <dir>`, and bare `VAR=…`/`export`
  assignments, across `&&`, `;` and `↵` breaks) is reclaimed, not just dimmed:
  - a leading `set -…` hygiene run drops outright, the way the `(timeout Ns)`
    suffix does (§9.3): errexit/pipefail/nounset never discriminate one row from
    another, and the status bullet already carries the outcome. The drop is
    scoped to the *leading* run, so an interior `set` stays
  - the remaining situating context (`cd`, assignments) folds to a dim `⋯` when
    it repeats the previous bash row's context, whatever separator either row was
    written with. The `⋯` stands in for the whole run and its trailing separator
    (`⋯ npm test`, never `⋯ && npm test`), neither crowns nor consumes. It is
    block-scoped: a `⋯` never points across visible prose, and never lands on a
    row with no real command after it; that row keeps its context, so no row
    goes dark. A distinct context prints once, on its first appearance
  - a `cd` target under the row's working directory prints relative to it, the
    way path rows do (§9.5): `cd ./.worktrees/fix`, not
    `cd ~/projects/repo/.worktrees/fix`
  - a lone `cd` whose target sits strictly below the previous bash row's lone
    `cd` target folds the shared part into the same mark: `cd ⋯/slack-bridge &&`.
    The `⋯` keeps one meaning: the previous bash row's context. The same
    block-scoping applies

### 9.5 Path rows

Read, edit and write rows dim what is boring and bolden what discriminates:

- the dim zone is the row's longest boring prefix: the block's common directory
  prefix (when at least two segments deep) or the row's cwd prefix, whichever is
  longer. Everything past it renders bold, divergent directories included. A lone
  row's boring prefix is its whole directory, so single calls keep the
  basename-only emphasis
- a path under the row's cwd collapses to a dim `./` plus the cwd-relative tail.
  Paths outside cwd keep their tildified absolute form; the asymmetry is itself
  information (in-repo against out-of-repo). "Under" is about the folder, not
  its spelling: when the text does not match, a symlinked ancestor that resolves
  to the cwd still counts, so `/tmp/demo/src/a.ts` under cwd `/private/tmp/demo`
  (macOS links `/tmp` there) reads `./src/a.ts`. The tail keeps the call's own
  spelling. The same rule decides a `cd` target (§9.4). `./` counts like `~` for emphasis:
  alone it is a trivial root marker, while `./src/` is a meaningful shared prefix
- Pi's compact `read docs <path>` and `read resource <path>` forms keep their
  useful classification word as dim apparatus, but the displayed path follows the
  same dim-prefix and bold-discriminator grammar as every other file read. A compact
  classification must not make one filename accent-coloured while its neighbours are
  neutral
- read `:line-range` spans stay warning-coloured, so scoped file reads remain
  visible
- a path row is Pi's header line alone. Pi draws an edit or write call with a
  preview under the header (the diff, or the first lines of the new file). The
  preview is content, not invocation, so it never joins the row the way §9.6
  joins other tools' continuation lines; the inline `+N -M` stands in for it
- edit and write rows carry their `+N -M` diff inline on the basename the same
  way, add-green / remove-red with the zero side dropped (§9.7). The magnitude
  rides the file it changed instead of drifting to a right column, and both
  qualifiers survive truncation as the protected tail (§9.8). A mutation therefore
  carries no size cell (its result is a confirmation, near-noise) and opts out of
  the block's fact columns (§9.7)

### 9.6 Native rows

Rows for other tools (`grep`, `web_search`, `fetch_content`, `mcp`, and kin)
reuse pi's native call rendering, not just its first line. Non-empty continuation
lines join the header with ` · `, with indentation and leading tree-branch markers
removed: `Ran` followed by `└ surf tabs.list` becomes `Ran · surf tabs.list`.
Middle truncation keeps the head and operative tail within the shared body budget.
Result rendering is never included; expanded rows remain native. Single-line calls
keep their existing presentation. Spans the native renderer left unstyled demote
to L3-dim; spans pi deliberately coloured (patterns, ranges, backticks) and
bold-only spans survive untouched. §9.3's "bold is the trace row's white" holds
for every tool, not just the hand-rebuilt rows.

### 9.7 Fact columns

The right-aligned suffix carries facts in columns that align down the block:

- a fact suffix must carry a fact: the char suffix is omitted below 100 ch, and
  a diff stat drops its zero side (`+2 -0` renders `+2`; `+0 -3` renders `-3`)
- columns are block-scoped: if any completed row in a block clears the floor,
  the size column is live and every completed row shows its cell, dim `0.0k ch`
  included. Inside a live column a blank is a misalignment, not a calm. A block
  with no row above the floor (a `mkdir`/`rm` cleanup run) shows nothing
- file-mutation diffs are not a suffix column: an edit/write carries `+N -M`
  inline on the basename (§9.5) and opts out of the size and diff columns, so a
  mixed read/edit block shows sizes on its reads and inline diffs on its edits,
  each row ending where its own fact does. A ragged right edge here is a legible
  asymmetry (reads flooded context, edits did not), not a misalignment. A rare
  non-mutation tool that reports a diff still right-aligns it in the suffix
- the size cell keeps the rightmost berth. A record row (§9.10) suppresses its
  size cell as noise unless the output reaches warning severity (§6): its result
  is porcelain about the event, not pulled context, but an output that balloons
  is a story of its own and re-earns the cell
- a row whose result carries an image block shows an image fact in the size
  cell's berth instead of a char count: `png 1044×646`, dim. The text note
  beside an image read is near-noise; counting only its chars claims the
  result was tiny when the model actually received the pixels. The image fact
  names what was pulled without pretending to know its token cost. It occupies
  the size cell for column alignment but does not light the block's size
  column: it is a what-fact, not a how-big-fact

### 9.8 Truncation

Truncation columns are deterministic and block-scoped. Every row in a block
shares one body budget: the width left after the block's widest fact suffix. A
truncated row cuts at exact columns: the head fills its share, a dim `…`, then a
tail of the reserved width, ending flush where the suffix column begins. Cuts are
measured in terminal columns, never characters. A wide grapheme (emoji, CJK)
straddling a cut is dropped whole and its vacated cell becomes padding, so the
row stays on the exact grid and can never overflow. Rows that fit their budget
simply end early, like prose. A mid-token cut beside a dim ellipsis is legible;
a wandering ellipsis column is not.

A compound bash row (two or more crowned commands, §9.4) is the exception. A
single middle cut keeps the opening context and the closing filter and drops
the commands between them, which are the reason the row exists. So a compound
row that overflows its budget fits by command instead:

- every crowned head stays visible. Each command keeps the start of its own
  text (head, subcommand, first arguments) and ends in a dim `… ` where its tail
  was cut; the trailing connector goes with the tail
- commands share the budget by water-filling: short commands render whole and
  the longest are cut back to a common length, so one long heredoc cannot
  starve its neighbours. The leading context (§9.4) takes part, cut in its
  middle so its final directory survives: `cd ./…/slack-bridge && `
- git's global options (`-c key=value`, `-C dir`, `--no-pager` and kin) fold to
  `…` in a cut command, so `git … commit` keeps its subcommand
- the row still ends flush at the suffix column, so the right edge holds; only
  the interior ellipses wander, one per cut command
- the leading context gives first. It carries no signal the row's cwd did not
  already carry (§9.4), so before any command loses a column the context is cut
  to its floor (`cd …/slack-bridge && `), and spare width returns to it last. A
  row of one command behind a leading context fits by unit on the same terms: the
  context is cut before the command, and the single middle cut is never allowed to
  land on the command because a `cd` spent the budget
- water-filling has a floor. A command cut below 24 columns (agent default, not a
  user rule: 2026-10-20) is a crown with no story: `rg -… rg -… rg … rg …` says
  "searched four times" and nothing else. When the plan would cut any command below
  the floor, the row wraps at command boundaries instead, exactly as a dir fold
  wraps at file boundaries (§9.9): a wrapped row is never lossier than the rows it
  replaced. Continuation lines keep the rail but not the bullet, indent to the
  command column (after `$ `), and a wrapped line ends with its dim connector so
  the command visibly continues. The fact suffix stays on the bullet line, so the
  block's fact column stays aligned against bullets. Lines share the block's body
  budget (§9.8); a lone command longer than a line still middle-cuts, and the
  row stops wrapping there
- wrapping is capped at 4 lines (agent default, not a user rule: 2026-10-20). A
  row with more commands than that packs the remainder onto its last line with the
  by-command fit above, so every head still shows; the rest is one zoom away
- a command that earned a record (§9.10) is never cut below the floor. The
  headline names an outcome, so the command that produced it must stay readable
  beside it. It keeps at least 24 columns from its head word, or its whole text
  when shorter. Leading assignments do not count; other commands give way first.
  When even the others' bare heads leave too little room, the earning command
  shares the cut like any other
- the record also buys the row its room. When a command longer than a line comes
  before a command that earned a record, that long command middle-cuts on a line
  of its own, ending with its connector (`… &&`), and the row wraps on. On the
  last line, the commands already there share it with the remainder, so a short
  earning command at the end is never squeezed into what a long one left over
  (`git merge … && git branc…`). Without a record ahead, neither applies: the row
  stops wrapping at a long command, as above, because a long script is not worth
  four lines for its own sake

A single-command row with no leading context keeps the middle cut: its tail (the
target file, the final filter) is usually what discriminates it.

### 9.9 Repetition folds

Identical compact invocations within one assistant step fold into one row with a dim
count: `mcp call linear_save_issue ×22`. The visible invocation is the key, so calls
with different hidden arguments may fold; calls from separate steps never do. Folded
rows sum landed result sizes and use the worst status: error, then running, then
success. Expanded rows split folds. Reads, file mutations, image results, record
rows and check rows stay separate because their row-specific facts matter. Ctrl+T restores native
rows.

Consecutive reads use a richer fold at two granularities sharing one grammar (both
adopted against a 400-session corpus of real transcripts, per §10):

- paginated reads of one file merge their ranges:
  `read …/index.ts:1-200,201-400 · 2 calls · 37.0k ch`
- consecutive reads of sibling files (the same exact directory) fold into one
  dir row: the shared directory prints once, then the basenames follow as a
  bold list with dim commas, each wearing its own warning `:ranges` (adjacent
  same-file calls merge their ranges first):
  `read ./extensions/pi-traceline/ index.ts:1-120, path-rows.ts · 3 calls · 15.8k ch`.
  The directory cell keeps §9.5's grammar: the block-scoped boring prefix is
  dim and a divergent dir tail stays a bold discriminator
- the fold compresses only the boring: a file whose combined result reaches
  warning severity (§6) keeps its own row (itself a pagination fold when it
  was paged) and splits the run, exactly as an error row does. What ballooned
  must stay visible in the size column; what folds is genuinely routine
- runs break on anything visible between the reads (prose, a collapsed
  thinking preview, another tool) and never reorder the transcript. Ctrl+T
  restores the individual native rows
- a dir fold that overflows the block's body budget (§9.8) wraps at file
  boundaries instead of truncating: dropped basenames would make the fold
  lossier than the rows it replaced. Continuation lines keep the rail but not
  the bullet (one entity, one bullet) and indent to the directory cell's
  column; a wrapped line ends with its dim comma, so the entity visibly
  continues. The `N calls · size` suffix stays on the bullet line, keeping the
  block's fact column aligned against bullets. A lone cell longer than a line
  still middle-truncates; wrapping never cuts mid-name
- the folded row speaks the block's shared suffix grammar; its `N calls · size`
  cell counts as its fact suffix in the block's reserve (§9.8)

### 9.10 Records

Some bash rows complete a consequential change to named project state: a commit,
a branch or worktree created or deleted, a push, a rebase, a PR or issue opened,
merged or closed, a release or package published. The test is a name the session
will refer to later. Their invocation says only what was attempted; the proof lives
in the result, which one-line mode hides. A row with that proof graduates to a
verb-led outcome row: the record leads, stated verb-first, and the command trails as
provenance behind its `$`: `pushed main $ git push`, `merged PR #87 $ gh pr merge 87
--squash`.

- the record is the headline because, once landed, the outcome is the row's
  identity: it joins the verb-first family (`read`, `edit`, `write`, `$`), so
  the left column scans as what happened. The `$` keeps its promise that what
  follows ran in a shell, which is why a record may never sit between `$` and
  the command (`$ pushed main git push` reads as a command named `pushed`)
- the headline survives truncation: the middle cut (§9.8) lands in the command,
  never in the record, its count or its `$`
- a record row's size cell is suppressed (§9.7): the record is the row's story,
  and a confirmation's length is not. At warning severity (§6) the cell
  re-earns its berth
- a bash row with no record keeps `$ command` at the left edge: rows lead with
  an outcome exactly when there demonstrably was one
- a failed push after a good commit still headlines `committed a4f21c9` on a red
  row: committed, demonstrably not landed
- facts chain in output order with the `·` separator; consecutive same-verb
  facts merge their data (`pushed main, v0.5.9`) only when their tones agree,
  so a forced push never hides inside a routine one
- overflow drops whole facts. A fact too long to fit even alone goes first, so
  the order below never spends a fact that fits on one that never will.
  Deletions go next (`deleted …`, `removed …`): they tidy up after the change
  the row was for, so a cramped `committed a4f21c9 · deleted branch docs` keeps
  the commit. Then the oldest go, because a row's later facts are usually its
  culmination (`committed` → `pushed` → `opened`). A merged cell's data are
  separate facts, so `pushed main, v0.5.9` narrows to `pushed v0.5.9`. Records
  take at most about a third of the row, so the command keeps its width; a
  mangled sha is worse than none
- a row that dropped facts says so: a dim `+N` closes the headline
  (`pushed main +1`), so a cramped row never hides that it did more. The count
  fits inside the cap like any fact, because a headline past its cap starves the
  command it stands for. It never costs the last fact its place: on a row too
  narrow for both, the fact stays and the count goes. The dropped facts are one
  zoom away
- records wear the ink of what they state: the cell renders success-toned bold,
  verb and datum together (`pushed main`, `released v0.5.9`), because a refname,
  tag or PR number is the event's identity. A commit sha stays dim beside its
  bold verb: a sha is copy-paste material, not news. A forced push tints
  warning; git's porcelain says it is a riskier state. The tone is per fact,
  not per row: red discriminators beside a green `committed a4f21c9` is the
  loudest and most honest rendering, exactly when state changed before a failure
- a datum whose evidence names its web address links there (`opened PR #88`
  opens the pull request): an OSC 8 hyperlink around the datum alone, never
  the verb, so the target stays small and the rest of the row keeps its click
  (§9.12.1). The address comes from the evidence or the command, never a guess:
  a URL in the output, a repository the output, `--repo` or a PR URL names, or
  the `url` of observed state. A bare `owner/repo` means github.com, as it does
  to gh by default. With none, the datum stays plain text. Links
  follow Pi's hyperlink capability: on a terminal Pi does not know to support
  them, nothing is emitted and the row reads exactly as before. A link adds no
  visible text, so it never changes width, fitting or alignment

Evidence comes from three sources. They are not ranked; each proves something
different, and each vocabulary entry names the sources it accepts and why its
wording follows from them.

- completion output: the command's own success line names the thing, and the
  datum comes from that line (`[main a4f21c9]`, `main -> main`, `Deleted branch
  fix (was a4f21c9).`). A line that announces work is not completion: `Preparing
  worktree (new branch 'fix')` counts only when git's `HEAD is now at` follows it,
  because a failed checkout prints `fatal:` in that place
- observed state: a later command in the same row asks about the same target and
  its whole output is the state (`MERGED`, or JSON whose top-level `state` is
  `MERGED`). Same target means the same number, no conflicting `--repo` or URL
  repository, and no `cd` in between; a query behind `||` runs only when the
  operation failed, so it proves nothing. State proves the PR is merged now, not
  that this row merged it; the record states the outcome the row was after
- quiet success: some CLIs succeed in silence (`gh pr merge` without a terminal,
  `git worktree remove`). The result is pi's `(no output)` with no error: nothing
  in the row printed, so no warning hides behind the exit status. The datum comes
  from the command, so the command must make the exit status the operation's own:
  - the row is a flat list of commands joined by `&&`, `;` or line breaks: no
    `if`, loops, `case`, functions, groups, subshells, heredocs or background `&`
  - the operation is the last command, and the separator before it is `&&`, `;`
    or a line break. After `||` the row succeeds without running it
  - no earlier command ends or disarms the shell: `exit`, `return`, `exec`,
    `eval`, `source`, `.`, `trap`, `alias`, `shopt`, or a `set` beyond `-e`,
    `-u`, `-x` and `-o pipefail` (`set -n` reads every later command without
    running it)
  - the target is literal (no `$`, glob or command substitution), the
    operation has no redirect or pipe, and no flag changes what exit 0 means
    (`--auto`, `--disable-auto`)
  - the entry cites why that CLI's exit 0 means the change happened. Merge
    queues can turn a merge into an enqueue, so observed state is the stronger
    evidence there

  Quiet success reads pi's exit status, as failure facts (§9.2.1) do. A Pi
  command prefix or spawn hook that rewrites the command can make both wrong;
  traceline renders the result it is given and does not run anything to check

Commands are recognised in a documented subset of shell: words, quotes,
escapes, comments, `&&`, `||`, `;`, `|`, `&`, line breaks, subshell parentheses
and heredocs. Leading `NAME=value` assignments, git's global options (`-C dir`,
`-c key=value`), the wrappers `env`, `command` and `time`, and the reserved word
before a command (`do gh issue close`) are looked through.

- a command named inside quotes, a comment or a heredoc body is not a command:
  `echo 'git commit'` earns nothing. A command inside `$(…)` or backticks counts
  for completion output, since `PR_URL=$(gh pr create …)` usually echoes it, but
  never for observed state or quiet success: its status is not the row's
- a dry run never counts (`--dry-run`, `git push -n`): its output imitates success
- commands run elsewhere stay unknown: `ssh host 'git push'`, `bash -c '…'`,
  `perl -e '…' git push`, `git rebase --exec 'git commit …'`

Each vocabulary entry is plain data, so adding a command means adding an entry,
not code. The built-in entries live in
[`extensions/pi-traceline/vocabulary.ts`](../extensions/pi-traceline/vocabulary.ts),
which is the list of what traceline records. An entry has:

- an `id` (`git.worktree.add`) and the `commands` it covers (`git checkout`,
  `git switch`)
- `requires`, options of which at least one must be present (`-b`), and
  `unless`, options that rule the invocation out (`--dry-run`). A short option
  matches inside a cluster (`-n` in `-nu`)
- `records`: completion-output rules, each an output pattern with named groups,
  the verb, a datum template over those groups (`PR #{number}`), and optionally a
  warning tone, an opaque datum, or an `href` template over the same groups
  (`{url}`, `https://github.com/{repo}/pull/{number}`). A link needs every group
  it names and an `http(s)` address; without them the record stands unlinked
- `examples`: real output with the records the entry must yield from it,
  including near misses that must yield none, and at least one that yields a
  record. An entry loads only when every example holds with the entry alone, so
  an entry's examples are its specification

A pattern can only read output. What it cannot say is code that belongs to a
built-in entry: a datum qualified by the command (`origin/fix`), a decoded
release tag, and the observed-state and quiet-success sources above.

Vocabulary comes in layers, applied in order: the built-ins, then entries other
extensions send, then the user's `~/.pi/agent/pi-traceline.json`, then the
project's `.pi/pi-traceline.json`. Each layer can:

- add an entry with a new `id`
- replace an entry by reusing its `id`. A replacement is the layer's data only,
  so a replaced `gh.pr.merge` no longer reads observed state or quiet success
- turn entries off with `disableVocabulary`, a list of ids. A later layer can
  add an entry with that id again

Only built-in entries carry code. Observed state and quiet success are safe only
because code reads the shell around the operation, so a layer of plain data can
only read completion output.

A problem leaves out only what it touches: a file that is not JSON, an entry
that does not parse, an example that does not hold, an id that no layer
defines. Traceline notifies once per problem, naming the layer and the entry
(`~/.pi/agent/pi-traceline.json: kubectl.apply: example 2 should yield nothing
but yields applied deployment.apps/web`), and the rest of the vocabulary loads.
The built-ins pass the same example check when traceline loads.

A project's vocabulary follows Pi's trust decision for the project: when the
user has told Pi not to trust it, its vocabulary is left out, because its
patterns run on every bash result. Pi asks only about projects that carry Pi's
own resources (`.pi/settings.json`, extensions, skills); a project whose `.pi`
holds only `pi-traceline.json` counts as trusted, so its vocabulary loads like
its other traceline settings. Another extension
sends a layer on Pi's event bus from its `session_start` handler or later,
`pi.events.emit("traceline:vocabulary", { source: "pi-kubectl", vocabulary:
[…] })`, and a later message from the same source replaces its earlier one.

- a worktree's datum is its branch, from git's line; a detached worktree shows
  its sha, dim like a commit's. A worktree removed shows its path as typed
- a local branch deletion names what it deleted, `deleted branch fix`: a bare
  `deleted docs` reads as files. A remote deletion is qualified by the remote the
  command names (`origin/fix`), since the output only names the ref, and keeps the
  bare verb because that ref may be a branch or a tag; with a local delete it
  merges into one cell, `deleted branch fix, origin/fix`
- `git tag` earns nothing. It succeeds in silence and would qualify for quiet
  success, but the release flow pushes the tag moments later and `pushed v0.5.9`
  states the same event with completion output
- local-only housekeeping stays ambient: `fetch`, `pull`, `merge`, `stash`,
  `reset`, `clone`, plain `checkout` and `switch`

Rarity keeps records on the right side of principle 3: a handful of green events
punctuate the wall; ambient green stays purged. A new entry must keep that:
`scripts/dev/bash-corpus/` replays real session results through the live parser
and reports how often each record fires and from which evidence.

### 9.10.1 Checks

Test, type-check, lint and format runs are the commonest compound rows, and
their outcome is the row's point. A bash row whose command names a known
checker and whose output carries that checker's summary leads with a check
fact, in the record position: `passed 1731 tests $ ⋯ pnpm test`.

- evidence only, as for records: the command must invoke the checker (a
  package script such as `pnpm test`, `npm run lint` or `npm run check`, or
  `vitest`, `jest`, `pytest`, `cargo test`, `node --test`, `tsc`, `eslint`,
  `oxlint`, `ruff`, `prettier`) and the output must carry its summary line. A
  word in a file name (`cat test-log.txt`) does not count, and silence is not a
  pass: a quiet `tsc` earns no fact
- recognised summaries: Vitest and Jest `Tests` lines with their `Test Files` and
  `Test Suites` lines, `node --test` pass/fail counts (spec `ℹ` or TAP `#`, on
  their own lines or joined onto one), pytest and cargo result lines, `tsc`
  errors, ESLint, oxlint, ruff and Biome problem counts, and Prettier's check
  verdict
- one summary is one run, and each run states its own fact. Counts never add up
  across runs: agents rerun checks in loops, before and after an edit, and as
  red-then-green comparisons, and a sum is a number no run printed (three runs
  of 17 tests are not `passed 51 tests`). Runs chain in output order and merge
  like records, so identical reruns collapse to `passed 17 tests` and a
  comparison reads `failed 1 of 2 tests · passed 2 tests`. cargo prints one
  result line per test target; the lines of one invocation are one run. A
  command that runs several different runners once each (`vitest` then
  `node --test`) checked several suites, not one suite several times, so their
  counts add up: `passed 11 tests`
- a pass needs the summary to prove zero failures: a Vitest or Jest total, a
  pytest line, a `node --test` `fail 0`. A run whose test files failed to load
  is not a pass even when every collected test passed: `failed 1 of 5 test
  files`. Nor is a Vitest run that reported unhandled errors:
  `found 1 unhandled error`. Cancelled `node --test` tests count as failed.
  When only the failure count survived the pipe, the fact states no total:
  `failed 3 tests`
- wording is verb-first: `passed 1731 tests`, `failed 3 of 1731 tests`,
  `failed 3 tests`, `failed 1 of 5 test files`, `found 2 type errors`,
  `found 5 lint errors`, `found 4 lint warnings`, `passed lint`,
  `passed format`, `found 2 unformatted files`. tsc prints its
  `Found N errors` summary only to a terminal, so a piped run (the usual agent
  shape) shows diagnostics alone and the fact reads `found type errors`: the
  diagnostics prove failure, but a `| head` may have hidden some of them
- a pass is health, not news: it renders neutral bold (§9.2), never green. A
  failure renders error bold and a warning-only result renders warning bold.
  Principle 3 holds: the wall stays calm until a check fails
- unlike a record, a check row keeps its size cell. Test output is pulled
  context, not porcelain about an event
- check facts share the record headline: they chain in output order with
  records, merge same-verb neighbours of the same tone
  (`passed 1731 tests, lint`), and obey the same one-third cap. On overflow a
  pass goes first, because it is health, not news; then deletions (§9.10); then
  records and warnings, oldest first; a failed check is dropped last. Dropped
  checks count in the headline's `+N`. A cramped row keeps
  `committed a4f21c9` over `passed 8 tests` and `found type errors` over an
  older pass or warning, and a merged cell gives up its oldest datum before
  the cell goes: `passed 30 tests, 13 tests` narrows to `passed 13 tests`. A
  failure is the row's news and the only explanation of a warning bullet, so a
  lone failed check may take up to half the row (agent default, not requested)
  before it goes
- check rows never repetition-fold (§9.9): their counts are row-specific

### 9.11 Collapsed thinking

A collapsed thinking run is exactly one display line. Every non-empty source
line from every adjacent thinking block is converted to plain inline text and
appended directly, separated by ` · `. Source newlines and Markdown
paragraph boundaries never become display rows. Empty or whitespace-only
thinking fragments do not render and do not break the run.

The line middle-truncates at the terminal width, preserving both its opening
context and the newest appended thought. Pi's native run label becomes that one
preview. Any non-thinking content entry, including text or a tool call, ends
the run and keeps the native boundary before the next one-line preview. A run
that cannot yield sanitized text keeps its native label.

In fullscreen mode, each collapsed preview keeps Pi's native reasoning-run click
region. Click a preview to expand that consecutive run in place, then click its
expanded reasoning to collapse it. Runs expand independently. The native
`thinkingVisibilityOverrides` map remains the only expansion state, and Ctrl+T
clears every override before applying the global visibility setting.

A consecutive run is the indivisible unit. Pi combines adjacent provider thinking
blocks into one Markdown component and one override, so Traceline does not present
those blocks or their lines as independently expandable traces. The compact line
may summarize many blocks and source lines, but its click opens the exact native
run that produced it.

With traceline loaded, Ctrl+T's effect is self-evident: every tool row collapses
to a trace line or expands back. So traceline suppresses pi's
`Thinking blocks: hidden/visible` status caption before it renders. The
suppression is surgical: only that exact text at the chat tail matches. Every
other status message announces an otherwise invisible action and passes through.

### 9.12 The zoom ladder

A trace line is the surface of a three-step ladder, and every deeper step
renders with pi's own machinery, so each zoom looks exactly like the view it
borrows from:

- z0, trace: the one-line row. The default whenever reasoning is hidden
- z1, expanded: pi's native tool row with full invocation and output, still
  without reasoning. Ctrl+O (pi's tools-expand keybinding) toggles it globally;
  drill mode (§9.13) pins it per row. Both write pi's own per-row `expanded`
  flag, so there is exactly one expansion state and it cannot desync
- z2, native: Ctrl+T shows reasoning and native tool rows, untouched by
  traceline

A session starts at z0. Pi stores reasoning visibility as one setting for every
session, so a Ctrl+T pressed to read one session's reasoning would otherwise open the
next session at z2. When a session starts (new, resumed or forked) with reasoning
visible, Traceline runs Pi's own thinking toggle once, so the state, the saved setting
and the rows match a Ctrl+T press, and the caption is suppressed as in §9.11. A reload
keeps the view on screen. `"startCompact": false` in the family config keeps Pi's
saved setting instead. The first frame is already z0: a resumed transcript never
flashes native rows before the trace.

Ctrl+T is decisive over z1: when Pi's global Ctrl+O expansion is active,
Traceline first collapses that expansion, then lets Pi's native reasoning toggle run.
Rows opened one at a time (by a click, a drill pin or an expanded notice) collapse
too; revealed groups and ledgers (§9.12.1) stay as they are. This guarantees that
the next hidden-reasoning view is z0 rather than remaining pinned at z1. Ctrl+O can
expand the rows again whenever z1 is wanted.

An expanded row opts out of trace-block grammar: it breaks the rail block
(§9.1), leaves its neighbours' fact and truncation columns (§9.7, §9.8), and
never participates in a read fold (§9.9); a trace block that follows one starts
with its own blank line. Collapsing back restores all of it. Expansion is the
one deliberate reflow in traceline: an expanded row grows in place and the
transcript moves to make room. The zero-reflow surfaces are z0 and drill
mode's numbering.

### 9.12.1 Pointer expansion (fullscreen)

Reasoning previews follow §9.11: a primary click toggles one native consecutive
thinking run. The preview replaces the native hidden-label child inside Pi's
existing `MouseRegion`, rather than replacing the assistant row's rendered string,
so hit geometry, links and selection remain Pi-owned.

A primary click on a compact tool row opens that call inline at z1; native Pi
click handling collapses it again. Calls expand independently, without opening
Drill or moving keyboard focus. Pi owns links, drag selection and scrolling;
blank group spacing and the outer margins are not click targets. A call becomes
expandable when its first result arrives, including partial output.

An aggregate wears `▸` in its existing status-bullet cell. Clicking it first
reveals its members as individual compact rows, without expanding any output.
The first revealed member wears `▾`: click that glyph to refold the original
group (also collapsing any expanded members), or click its body to expand only
that call. Other members retain the ordinary `›` bullet. A native-expanded first
member must be collapsed before its group control is visible again.

Revealed membership is a snapshot: later calls do not silently join it, and its
members do not automatically refold after individual collapse. It is transient
view state, retained through redraws and streaming, reset on reload/session
replacement. Pi's per-row `expanded` remains the only output-expansion state;
Ctrl+O still sets all rows and Ctrl+T collapses them all (§9.12). Regular
terminal-scrollback mode never captures the mouse. Mouse expansion is inactive
while Drill is open, preserving its frozen keyboard targets.

### 9.13 Drill mode

Drill mode answers "show me that row" without leaving the transcript: the live
transcript is the picker, and every zoom target is named by a number in the
row's own gutter.

Entry and exit:

- `alt+t` (configurable via `drillKey` in the family config) or `/drill`
  enters; esc exits. Entering swaps the editor for a two-line hint bar in the
  §8 header form (`[Traceline] drill · row 1 of 37` plus one dim key-hint
  line); the editor draft is restored on exit
- the transcript does not reflow: numbering re-inks the prefix of rows already
  on screen, and one line stays one line
- the mode owns only its documented keys, all unmodified. A modifier chord it
  does not understand (option+up, option+enter, ctrl+c, …) exits the mode at
  once, from the hint bar or the pager alike, and is not consumed: pi restores
  the editor synchronously, the same keystroke lands there, and it does what
  it always does. Drill never silently eats a chord that means something
  outside it. Re-pressing the entry chord therefore re-freezes the numbering
  through its own shortcut, and a key release never exits

Numbering:

- the number cell replaces the rail at identical width: the six-column prefix
  (§9.1) becomes a right-aligned number in the first three columns, a space,
  the row's `›` bullet with its status ink, a space
- 1 is the most recent visible target, counting up into history. A folded read
  run (§9.9) is one target with one number; a multi-line dir fold wears it on
  the bullet line, and its continuation lines keep the plain rail. Numbers
  freeze on entry; rows that stream in during drill mode render as plain
  unnumbered trace rows
- an expanded row (§9.12 z1) takes its number on the blank spacer line pi
  renders above the native row, in the same cell grammar; if that line is
  missing, the row stays selectable but shows no number. Rows past 999 keep
  the rail
- the selected row's number wears accent bold; every other number is dim.
  Selection is a legitimate accent use under §3's "sparingly": exactly one
  cell wears it, and only inside an explicitly entered mode

Selection:

- digits type a number, which commits the moment no longer valid number could
  follow (`5` opens instantly when 37 targets exist; `1` waits for a second
  digit or enter). Backspace edits the buffer, enter forces the commit
- `j`/`k` and the arrow keys step through targets in transcript order; enter
  peeks the selection
- `p` toggles the selected row's expansion (§9.12 z1) in place

The peek pager:

- enter (or a committed number) opens a full-screen overlay pager. The
  transcript beneath is untouched, and esc returns to identical pixels
- the pager is a §8 panel: a `[Traceline] peek · row 3 of 37` brand line, one
  dim hint line, then the row's own trace lines as the anchor, the full
  invocation, and the complete result, each section under a dim label. A
  folded read run renders one invocation and result section per call
- the pager is the fidelity surface: everything the model saw, the reader can
  see here. The trace line may truncate and the transcript may fold, but the
  pager never shows less than the call and result the model exchanged
- the invocation section uses pi's call renderer with its real newlines when
  the tool has one. A tool without a call renderer (papercut, MCP tools, most
  extension tools) renders its complete arguments instead: the tool name, then
  one aligned `key  value` row per argument (keys dim in one left-aligned
  column, string values verbatim with wrapped continuations hanging at the
  value column, nested objects as indented JSON). The arguments are the
  invocation; a bare tool name is not
- every result block is accounted for. Text blocks render complete. An image
  block always renders its fact line, `image · png · 1044×646 · 65.6k bytes`
  (§4 grammar: what, then how big), and on a terminal whose capabilities
  support inline images it renders the pixels too, mirroring pi's own native
  tool row: the row's `showImages` setting is honoured, and kitty PNG
  conversions already made by pi's row are reused rather than redone. Any
  other block type renders its type and what metadata it carries, never a
  bare bracket
- a text result that is provably code renders as code, ink-only: the text is
  untouched. A read whose path names a code language gets pi's own syntax
  highlighter (theme-derived), a dim right-aligned line-number gutter counting
  from the call's offset, and a language cell on the result label. A wrapped
  code line's continuations keep a blank gutter cell and hang under the code's
  own indentation, so wrapping never destroys the shape of the code. A bash
  result earns the same ink, without the gutter, only when its command is one
  plain `cat`/`sed`/`head`/`tail` of a single code file with no pipes, chains
  or redirects: highlighting is a claim about what the text is (§7), and
  anything less certain stays plain
- an inline image is atomic under scrolling. The pager scrolls by line
  windowing, but a terminal image escape sequence cannot be sliced: an image
  renders its pixels only when its full cell block lies inside the viewport;
  a partially scrolled image shows its dim fact line in place (`scroll to
  view`), never a clipped or overdrawn image. Images are sized to fit the
  viewport so full visibility is always reachable
- kitty image ids allocated by the pager are deleted when it closes. The pager
  cleans up every terminal-state side effect it created, on exit and on shutdown
- `j`/`k`, the arrows, page keys and `g`/`G` scroll; `h`/`l` and left/right
  move to the neighbouring numbered target without closing; `p` toggles
  expansion; digits jump; esc, enter or `q` closes back to drill mode

Mouse:

- Traceline never enables, disables, parses or consumes terminal mouse
  reporting. Pi and the terminal own scrolling, selection and links in every
  mode
- drill mode stays keyboard-only. Future row clicking must use a public Pi
  component-click API, never a render-wide hit map or raw terminal mouse input

### 9.14 Composed calls

A composed call is one model-issued tool call that runs other tools while it
executes: a `codemode` script, or any tool that calls `ctx.executeTool()`. Pi
records those nested calls on the parent's result (`nestedCalls`, and for codemode
`details.calls`, streamed while the script runs) and emits their `tool_execution_*`
events with a `parentToolCallId`. Only the script's own output reaches the model;
the nested calls are how it got there. A trace states effects, not means: a composed
row never shows its script source at z0.

The row:

- verb-led like every row (§9.2): the tool name in L0 bold, then a dim count cell
  (`7 calls`, `1 call`; a codemode script that called nothing says `script only`),
  then the member summary. The bullet carries the composed call's own status
- members reuse §9.9's fold grammar: nested calls fold by tool in first-appearance
  order, `·`-separated, each an L0-bold tool name with a dim `×N` when repeated. A
  namespaced tool (`mcp__monaco__get_account`) keeps the family's path grammar
  (§9.5): dim `monaco/` apparatus, bold `get_account` discriminator. Bash members
  render as `$` plus the crown of their first command (`$ find`), or `$ ×N` when
  repeated. A file member carries its one distinct path (cwd-relative, boring prefix
  dim, basename bold, a read's warning `:range`), or the one shared directory when
  several files sit in it; otherwise no target. A fold compresses only the boring,
  and a row cannot carry twenty paths
- tone is per member, not per row (§9.10's rule): the verb wears the composed
  call's own status, and each member wears its own. A nested failure inside a call
  that completed is a partial state (§2): the member wears a warning `✗N` after its
  count, and its name tints error only when every one of its calls failed. A script
  that died on an uncaught nested rejection therefore reads red `codemode`, neutral
  `read · write`, red `edit ✗1`: the script failed because edit failed, and the
  write it made first is still on disk. Tinting every member red would claim three
  failures where there was one. The row's failure fact (§9.2.1) says what the
  script threw
- wall time is a tempo fact pi reports (`Wall time N seconds`, an event-boundary
  observation per §10.1), so a composed row may carry it: dim, after the count,
  only once it clears 10s (agent default, not a user rule: 2026-09-30). When one
  member's recorded duration is at least half of that wall, that member wears its
  duration, so the slow child is named without expanding anything
- the size cell keeps its meaning: what reached the model. A composed call whose
  tool cut its output to a cap (codemode's `max_output_tokens`, spilled to a file)
  earned a `trimmed` fact: the model provably did not see what it asked for. The
  fact renders in warning ink ahead of the size cell (`trimmed · 40.3k ch`), in the
  suffix so the size column stays aligned, and it lights the block's size column
  like any warning-severity cell (§9.7)
- while the call runs, the count and members come from the streamed ledger and the
  bullet is running ink (§9.2); nothing is invented ahead of the record

The ledger:

- the ledger is the trace. `codemode` is a batching mechanism, not an action: the
  rows a reader wants are the reads, edits and commands the script made, exactly
  the rows the model would have produced without it. So a composed row with at
  least one nested call reveals its ledger by default: one compact line per nested
  call, in call order, indented one gutter under the parent (`  ▏   › body`) so the
  rail still fuses the block. The parent keeps its line as the header (its bullet
  the script's status, its size cell what reached the model) and wears `▾`
- the ledger compresses only the boring, with §9.9's folds: consecutive reads of
  one file merge their ranges, consecutive reads of sibling files fold into one
  dir line (`read ./docs/ a.md, b.md:1-40`, wrapping at file boundaries), and
  identical invocations fold with a dim `×N`. A failed call never folds and splits
  the run, as in §9.9. A folded line sums its live sizes and drops its duration
  cell: nested calls run concurrently, so a sum is a number no event reported
  (§10.1)
- a ledger that would still run past 12 lines after folding (agent default, not a
  user rule: 2026-10-20; `ledgerMaxLines` in the family config) starts folded
  behind `▸`, because a 40-line ledger under every fan-out script is a wall, not
  a trace. `revealLedgers: false` in the config starts every ledger folded. The
  parent's `▾` refolds a revealed ledger and the `▸` reveals a folded one; clicking
  the parent's body or a ledger line opens the parent at z1 (pi's native row, which
  shows the script, pi's own call list and the output), because a nested call has
  no row of its own to expand
- each ledger line speaks its tool's grammar: `read` with the §9.5 path treatment,
  `$` with crowns (§9.4), a namespaced name with its dim prefix, and otherwise the
  fallback `name` plus dim compact arguments. A bash line relativizes its leading
  `cd` against the parent's cwd (§9.4) and fits by unit under §9.8, so a worktree
  `cd` can never spend the budget the command needed. Its bullet carries that
  call's status; an error line tints its discriminators and carries its failure
  fact (§9.2.1) in the ledger's suffix, error ink; a call cut off by the script
  ending or a timeout carries `cancelled` there, dim
- the ledger's fact column is duration (§4 latency grammar, dim) and, when known,
  result size. Nested result sizes are observed live from `tool_execution_end`
  events; pi does not persist them, so a resumed session's ledger shows durations
  only, exactly as a resumed session's calls are simply not timed (§10.1). A live
  size cell follows §6 severity and §9.7's column rule within the ledger. Codemode
  caps the error text it persists, so a nested failure fact is read from the live
  event when there is one and from the persisted preview otherwise
- ledger lines share one body budget (§9.8) and one right edge; middle truncation
  protects each line's operative tail
- a click on the parent's bullet is transient view state like §9.12.1's revealed
  membership: kept through redraws and streaming, reset on reload or session
  replacement, after which the default applies again. Drill mode numbers the
  composed row as one target; its pager shows the complete script with pi's
  syntax ink, the full ledger under a `calls` label, then the result

### 9.15 Summaries (experimental)

A trace row is short by design, and a long command or a long stretch of
reasoning can lose most of itself to that. A summary is a model's gist of what
the row had to leave out. It is interpretation, not evidence, so it never looks
like a record or a fact:

- it is off by default. Only the user's own `~/.pi/agent/pi-traceline.json`
  can turn it on (`"summaries": true`, or `{ "model": "provider/id" }`;
  `openai-codex/gpt-6-luna` by default): a project must not be able to send the
  user's commands and reasoning to a model
- it opens with `≈`, the mark of a gist, beside `~` for estimates (principle 4).
  It never takes the record slot (§9.10), never wears status or outcome ink, and
  states what the row does, not whether it worked
- the `≈` is a marker, L3 dim; the words are L2 muted, the level of a
  description (§2). A gist is the one sentence in a trace row, read rather than
  scanned, and the apparatus grey is too faint to read as prose. It is the stated
  exception to §9.3's single supporting grey: it sits on its own line behind `≈`,
  so it does not read as a second shade of argument text. It stays below `text`,
  so a gist never outshines the row it describes. A thinking gist keeps Pi's own
  thinking-label ink, which sits at the same level
- a gist is never cut. It wraps at word boundaries, each further line hanging
  under its first word. It is short by request (60 characters) and capped at 120,
  so wrapping costs a line or two only on narrow rows, which are the rows whose
  command was cut hardest and need the gist most. Control characters in a reply
  are dropped: a gist is plain words
- a bash row earns one when its command is wider than the row's first line, so
  traceline had to cut or wrap it (§9.8). The gist takes the lines under the row,
  after any wrapped continuation: rail, no bullet, at the body column under the
  row's first word, `≈ lints, type-checks and commits slack-bridge`. It is a note
  about the row, not more command, so it does not indent to the command column,
  and it has the row's full width, since it carries no fact suffix. The command
  keeps its place as provenance; the gist never replaces it
- a collapsed thinking run (§9.11) earns one when its preview had to be cut. The
  gist takes the preview's place, `≈ checks whether the push landed before
  merging`, wrapping under its first word when the line is too narrow; the run's
  own words stay one click away
- only settled text earns a gist: a call once its result arrives, a thinking run
  once anything follows it in the message. Text that is still streaming would
  ask again with every token
- the original stays one zoom away (§9.12), so a wrong gist costs a click

Gists are asked for in batches as rows settle, up to four batches at once, and
each is stored in the session as a custom entry keyed by a hash of its text. A
replayed or resumed session reads saved gists back without asking for them
again. A row waiting for its gist renders exactly as it would without summaries,
so the transcript never waits on a model; a gist that fails is not asked for
again in that installed state.

Summary usage belongs to the request, including replies that contain no usable
gist. Each request records its id, model and item count before dispatch, then its
full reported usage and estimated cost before parsing the reply. Gists refer to
that request rather than allocate shares of its cost. A request without reported
usage remains unknown, including a transport failure or a reply received after
its session ended. Late replies never write into a different session. A batch
shares no prompt prefix with the next, so each request asks for no prompt cache
(`cacheRetention: "none"`).

On a Pi with `pi.appendUsage`, the reported usage goes to Pi as a
`traceline_summary` usage entry, so Pi's own session total and `/session` count
it once. A `side-call` custom entry follows it at once with the provider, model,
latency, stop reason, the reply's text, the request id and `parentTurnId`, the
latest message entry on the branch when the request launched. Neither enters the
chat or the model's context. The side-call settles its request, so the footer
never counts it again.

On an older Pi, the session total stays unchanged. Traceline shows its separate
summary cost in Pi's native footer status slot: `summaries $0.001 extra`. A positive amount that
would round to zero reads `<$0.001`, using the money grammar's smallest displayed
unit (§4). Unreported usage adds `+ unknown`; when nothing has reported a cost,
the status reads `summaries cost unknown (extra)`. Older per-gist cost shares
contribute their known amounts with `+ unknown`, because missing replies could
have incurred unrecorded costs. They are never counted again for a request-bound
gist. On a newer Pi the status shows only what Pi's total lacks: costs
saved by an older Pi, and requests still without a usage report.

The status totals the whole session file, including abandoned branches, as Pi's
own cost total does. It restores on reload or resume even when new summaries are
disabled or their model is unavailable, clears on a session change or shutdown,
and stays absent before any summary request or saved gist. Headless children
cannot change the TUI owner's status.

### 9.16 Notice rows

An extension notice is a message that arrived in the transcript without the model
asking for it: a subagent's result or question, a supervisor's reply, a watchdog
warning. Pi draws every one as a padded block on the custom-message background,
with a blank line above, whether it carries one sentence or a page. Between trace
rows those blocks are the loudest thing on screen, and they say the least: the
model already read the text, and the trace is about what happened. So with reasoning
hidden (z0, §9.12) a notice is one trace row, and the block is one zoom away:

```
  ▏ › [subagent] worker needs a decision
  ▏ › [subagent] reply sent to worker
  ▏ › [subagent] worker completed                                      4.2k ch
  ▏ › [my-extension] Deploy finished for api-gateway                   0.3k ch
```

- the rule is generic, not per extension: any custom message or custom entry Pi
  shows in the chat is a notice row. Traceline never registers a message renderer
  of its own and never competes with the extension's, so load order cannot change
  what a notice says; it substitutes the row's geometry the way it does for tool
  rows and leaves the extension's component in place for z1
- the row is `[label] headline`. The label is the extension's own when its
  collapsed rendering opens with one (`[subagent]`), else the message's
  `customType`, which is exactly what Pi's default renderer prints. The label
  renders neutral bold, the verb's treatment (§9.2); the headline sits at the one
  supporting dim (§9.3)
- the headline is, in order: a `summary` string the extension put in the message's
  `details` (or the entry's `data`), an explicit one-line contract any extension
  can adopt without knowing about Traceline's internals; else the first line of the
  extension's own collapsed rendering, without its `(… to expand)` hint, which is
  the sentence the author already chose for the collapsed state; else the first
  meaningful line of the text the model read, with leading Markdown heading, quote
  and list markers and inline emphasis removed. A message with none of these is
  its bare label
- status ink survives, apparatus ink does not: a span of the collapsed rendering
  in the theme's success, warning or error colour keeps it (`needs a decision`
  stays warning), because that is the one thing the author coloured on purpose;
  every other foreground and every background drops, and unstyled spans demote to
  dim as on native rows (§9.6). This holds the one-supporting-grey rule without
  flattening the only signal a reader needs before deciding whether to expand
- the bullet is the glyph in Pi's `customMessageLabel` colour, not a status tone: a
  notice has no success or failure of its own, and the bullet's job here is to say
  "not a call" at the one cell that identifies every row
- a custom message's content is pulled context exactly like a tool result, so the
  row carries the char cell (§9.7) under the same floor and severity; a custom
  entry has no model-facing text and no cell
- a compact notice is a member of the surrounding trace block (§9.1): it sits
  tight under the row before it and the row after it sits tight under it, the rail
  fuses across, and it neither breaks §9.4's `⋯` context nor the block's columns.
  An expanded notice opts out exactly as an expanded tool row does (§9.12): it
  breaks the block and the trace after it starts with its own blank line
- z1 is the extension's own block, untouched: Ctrl+O's global expansion reaches a
  notice because Pi already toggles every expandable chat child, and in fullscreen
  mode a click on the compact row opens it while a click on the opened block
  collapses it again. With reasoning visible (z2) Traceline does nothing to a
  notice at all. Drill mode (§9.13) numbers tool rows only; a notice is not a call

## 10. Tempo facts

Meantime decomposes the loop's wall-clock: where the time went, and why. Its lines
are loop-economics facts (`◍`, §1) in one currency, milliseconds measured at event
boundaries, and the honesty rules (§4, §7) apply with full force because time is the
surface users feel most and can verify least.

### 10.1 Measurement honesty

- every duration is an event-boundary observation from this process: request sent,
  first typed content event, stream segment starts and ends, tool execution starts
  and ends. Nothing comes from provider-reported timing (none exists), and nothing is
  reconstructed from session history: message timestamps cannot yield first-token
  latency or segment splits, so a resumed session's earlier calls are simply not
  timed. The panel hint says so once
- time to first token is measured at the harness boundary (request sent to first
  typed content event) and bundles network, queue, and prefill. It is one number on
  purpose: the split is not observable, so no split is claimed. Prefill work is
  still nameable as a cause from usage evidence (uncached prompt tokens)
- the request boundary is the first provider attempt after Pi's `context` event.
  Background cache-warming requests have no `context` event and are ignored. Retries
  inside the provider stream stay within that timed call; a Pi retry cycle emits a new
  `context` event and becomes a new call
- rates wear the §4 grammar: live writing rate is estimated from streamed chars and
  wears `~`; thinking has no live rate because its text is not reliable token evidence
  across providers. Resolved rate is exact provider output over the observed stream
  span. Writing calibration excludes provider-reported reasoning tokens and skips calls
  without a usable split. Silent reasoning has no resolved rate because its generation
  start is not observable
- a silent pre-text gap is `waiting`, never `thinking`, until usage confirms
  reasoning tokens (§7: no definite words on soft evidence). A resolved call whose
  usage reports reasoning tokens but whose stream carried no thinking blocks marks
  its wait as including silent reasoning rather than inventing a thinking span
- parallel tools report wall-clock (the interval union), never a sum of durations;
  overlap is noted, not double-counted. Live tool time uses the same interval union,
  excluding harness gaps before and between executions

### 10.2 Segments

A model call decomposes into wait (request to first content), thinking (streamed
thinking spans), and writing (streamed text and tool-argument spans; both are the
model emitting output tokens). After the call come the tool phase (wall-clock across
the executions that follow it) and the harness gap (call end to next request, minus
tool wall-clock): the invisible tax of pi plus extensions. Segment spans run from
typed stream events; stalls inside a segment belong to that segment. The columns do
not claim to sum to the call's total: unattributed stream stalls exist and are not
invented into a bucket.

Out-of-run time is idle (agent settled to next agent start). Idle is a first-class
bucket, not noise; it is often the session's punchline.

### 10.3 Surfaces

- the live widget is one `◍` line above the editor showing the current phase and its
  elapsed time: `waiting · 12s`, `thinking · 42s`, `writing · 8s · ~48 tok/s`,
  `tools · 31s · 2 running`. It renders in running ink,
  turning warning once the wait passes the slow-start bar, and hides when the loop
  is idle (principle 6: pi's footer already counts elapsed time; the widget exists
  to decompose an active wait, not to be a clock)
- anomaly notices are chat lines appended at resolution: past tense, exact numbers,
  cause last and dim (§5), `cause unknown` when unknown (§7):
  `slow start · first token 14s (median 1.9s) · cause: prefill 138.2k uncached prompt tokens`
- baselines are relative and per model: the rolling median of this session's
  resolved values. Absolute thresholds lie across models and prompt sizes; a notice
  needs a minimum number of resolved samples plus an absolute floor, so short
  sessions and ordinary variance stay silent
- `/pace` renders the panel (§8): one aligned row per call (ttft, think, write,
  tools, total, out, tok/s; absent facts render `—`), a totals row, and one session <!-- agent-lint-disable-line POG007 -->
  line with a `█▒` share bar of active (accent) against idle (dim). A mixed-model
  ledger says how many models it contains and marks each model transition on its row

## 11. Changing the language

- design changes are decisions: record them here first, then implement
- goldens are the visual regression net. Regenerate with `UPDATE_GOLDENS=1
  npm test` and review the diff like code. Test design notes: docs/testing.md
- judge bash-ink rules against real usage, not intuition:
  `scripts/dev/bash-corpus/` replays 51k real invocations through the live
  pipeline and reports what wears the crown. Run it before and after a rule
  change and diff the censuses

## Appendix: old section numbers

This document was rewritten on 2026-07-04 from a layered amendment log into the
current-state rules above. Sections 1 to 7 kept their numbers. On 2026-07-10 the
tempo-facts section (meantime) took the §10 slot and "Changing the language" moved
from §10 to §11; citations of "§10 (goldens/design changes)" written before that
date mean today's §11. The changelog and
old commit messages cite the retired sections; they map as follows:

| old | new |
|---|---|
| §8 (style.ts sketch), §10 (testing) | the code and docs/testing.md |
| §9 (conformance lists), §11 (resolved questions) | folded into §1 to §8 |
| §12.1, §12.14 | §9.2 |
| §12.2, §12.9, §12.11 | §9.3 |
| §12.3, §12.8, §12.21 | §9.1 |
| §12.4, §12.16, §12.18 | §9.5 |
| §12.5, §12.6, §12.7 | §8 |
| §12.10 | §5 |
| §12.12 | §9.6 |
| §12.13, §12.15, §12.22, §12.27 | §9.7 |
| §12.17 | §9.8 |
| §12.19, §12.28 | §9.10 |
| §12.20, §12.23, §12.25, §12.26 | §9.4 |
| §12.24 | §9.11 |
