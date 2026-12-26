# Changelog

## 0.23.0 (2026-12-26)

- Cachemire watches side requests: calls an extension makes beside the agent loop, such
  as a session name, a reply to a message typed mid-run or a background check. Pi's
  request hooks never see them, so Cachemire reads the usage entry each one saves in the
  session, and needs nothing from the extension. A side request on the agent's model that
  pays full price for a prefix the agent had cached is reported by name, with what it
  read, what it sent uncached and what it cost; from the second loss the line carries the
  session's count and cost. `/cache` lists every side request by kind and model. Replayed
  over one long session, this reports 382 of 1,250 side requests, which cost $251 of the
  $315 spent on them, and none of the 512 small or other-model ones.
- An unexplained break says how far into the provider's promise it happened, for example
  `unknown (provider did not expose why; 8s into a 5m TTL)`.

## 0.22.0 (2026-12-25)

- Cachemire reports a call that loses a material amount of cache even when it read most
  of it. A call was a hit once it read 80% of what the last call cached, so a 300k prompt
  could re-write 50k tokens in silence. A hit now also needs the unread part to be under
  the warning threshold (`missWarnTokens`, or `missWarnUsd` at the model's rates);
  otherwise the call is partial and names the tokens lost. In one long Claude Code session
  this raised the calls reported from 57 to 135, covering $100 of $101 of lost cache
  instead of $89, and left the GPT calls reported at 4.
- The turn line's `% cached` counts tokens written to the cache as prompt tokens that were
  not read from it. A turn that re-wrote 56k tokens and read 73k showed "100% cached".
- Cachemire names the cause of a break on Claude Code subscription models when the
  provider hands Pi its request, as the pi-claude-code fork now does: the cache clock
  takes the lifetime from that request's own markers, and a restart that changes the
  history is named when the request is sent. Notes that Claude Code moves to the end of
  each request sit after the last cache marker and are not read as a rewrite.

## 0.21.3 (2026-12-22)

- Cachemire's compaction warning works for Claude Code models. Their calls skip Pi's
  request hook, so Cachemire could not place replies on the session path: after a reload
  or resume the warning stayed up through later replies, and in a fresh session it never
  showed. It now shows after a compaction and clears at the next billed reply.

## 0.21.2 (2026-12-21)

- A resumed session's first frame is the trace. Pi draws a resumed transcript just after
  the session starts, and Traceline restyled Pi's rows only once it saw the first one, so
  Pi could paint its own rows for a frame before the trace replaced them. Traceline now
  restyles Pi's row types when the session starts. This also fixes the drill smoke test,
  which sometimes caught that frame and failed.

## 0.21.1 (2026-12-21)

- Traceline rows no longer pass escape sequences from session text to the terminal. A
  tool argument or result could carry one, for example a path that set the window title
  or output that cleared the screen, and a trace row, a row Pi draws itself and the peek
  pager all printed it. Rows now keep only colour and links.

## 0.21.0 (2026-12-21)

- Traceline has a public renderer, `extensions/pi-traceline/render.ts`:
  `renderTraceRows(calls, width, { theme, cwd, wrap, renderers })` draws saved tool calls
  as trace rows outside Pi's transcript, with the transcript's folds and facts, and leaves
  the live transcript as it was. `wrap: false` keeps every row to one line. Vibes uses it
  for the parked-session card.
- Traceline's row grammar moved out of `index.ts` into `rows.ts`, which draws for a
  surface: where rows sit, their theme, and whether commands wrap and ledgers open. The
  live transcript and `render.ts` each pass their own, so neither touches the other's
  state. Rendering is unchanged.

## 0.20.1 (2026-12-21)

- Releases publish from GitHub Actions through npm trusted publishing, with provenance
  recording the commit and workflow that built each version. No npm token can publish
  the package. `package.json` now names the repository.

## 0.20.0 (2026-12-21)

- Traceline summaries ask for no prompt cache (`cacheRetention: "none"`); a batch never
  reuses the previous one's prompt. On a Pi with `pi.appendUsage`, each request's usage
  joins Pi's own session total as `traceline_summary` usage, followed by a `side-call`
  entry (provider, model, parent turn, latency, reply text, stop reason, request id). The
  footer then shows only costs saved by an older Pi and requests without a usage report.
  Older Pis keep the separate `summaries … extra` accounting.
- Contextimate and Cachemire treat `claude-code` (pi-claude-code) models as Claude on
  Anthropic's wire: the Anthropic tool-payload estimate replaces the OpenAI fallback, and
  Claude Code's `default` alias gets the Anthropic tokenizer heuristic.
- Cachemire takes a `claude-code` model's cache lifetime from its Pi `promptCache` record
  for the active retention tier, so a provider or `models.json` override that declares 5
  minutes runs a 5-minute clock. Models that declare nothing keep the 1-hour clock.
- Traceline's compact rows refresh when Pi 1.10+ defers tool-argument updates until its
  own render, so a row no longer keeps showing an earlier path.

## 0.19.1 (2026-12-12)

- Traceline starts every new, resumed or forked session on the trace. Pi saves reasoning
  visibility once for all sessions, so showing reasoning in one session used to open the
  next one in the full view until you pressed `Ctrl+T`. `/reload` keeps the current view,
  and `"startCompact": false` in `pi-traceline.json` restores the old behaviour.

## 0.19.0 (2026-12-12)

- Cachemire runs a 1-hour cache clock for `claude-code` (pi-claude-code) calls. Claude Code
  sends the request itself, so Cachemire takes the TTL from the route and times the call
  from the message start. The clock previously stayed hidden as `retention unknown`.
- Traceline sends summary batches as soon as rows settle instead of waiting for the
  previous batch's reply; up to four requests progress concurrently.
- Contextimate's request-only text attribution runs synchronously; nothing in it
  awaited.
- Isolate session ledgers and panels from in-process children; RPC keeps its own
  Cachemire and Meantime notifications without taking the terminal's widgets.
- Exclude cache-warm replays from request evidence and timing; use the final
  strict-schema fallback payload for Cachemire comparisons.
- Preserve Cachemire's compaction warning across reload/resume, clear it on earlier
  branches, and prevent cancelled compactions from misclassifying later calls.
- Keep unbilled and nested tools out of unrelated Meantime call timing.
- Restrict `/drill` to Traceline's terminal owner.
- Cachemire works out model-switch, thinking-change and compaction state from the
  session instead of storing it, and books live, warm and restored calls through one
  function. `/cache` in a restored session names the billed provider before the first
  new call.
- Cachemire's clock picks up Pi's cache-warmer refreshes as it ticks, instead of
  counting down to an expiry the refresh prevented until the next request.

## 0.18.4 (2026-10-28)

- Traceline links PR and issue numbers in record headlines (`opened PR #88`,
  `merged PR #87`, `closed #12`) to their GitHub pages when the output or command
  names the repository. Click the number in fullscreen mode, or use your terminal's
  link gesture. Links follow Pi's hyperlink setting, so terminals Pi does not know
  to support them show plain text as before. Vocabulary entries can link their own
  datum with an `href` template.

## 0.18.3 (2026-10-22)

- All four extensions read global configuration from Pi's active agent directory,
  respecting `PI_CODING_AGENT_DIR`. Project and explicit Contextimate overrides
  keep their existing precedence. Reported by @hifanx in #185; fixed in #187.

## 0.18.2 (2026-10-22)

- Contextimate's `Request-only` attribution works in bundled Pi installs, which include
  the standard `npm install -g` install of Pi (since 0.84.3) and Homebrew. OpenAI
  Responses (including Codex and Azure) and Anthropic text requests no longer print
  `Cannot find module '@earendil-works/pi-ai'` after assistant turns, while
  request-only additions are still counted. (#181)

## 0.18.1 (2026-10-18)

- Traceline's Ctrl+T now collapses rows that were opened one at a time. A tool row
  opened by a click or a drill pin, or an expanded notice, used to stay open after
  hiding and showing reasoning again; only Ctrl+O's expand-all was collapsed.
  Revealed groups and ledgers keep their state.

## 0.18.0 (2026-10-17)

- Contextimate shows conversation text added only for a provider request in a separate
  `Request-only` row. It keeps Pi's provider total unchanged, avoids counting those
  additions as harness or tool growth, and saves counts rather than injected text.
  Attribution survives reload and branch changes. Native OpenAI Responses, Codex and
  Anthropic text requests are reconciled after context hooks; other formats and
  image-bearing requests retain the earlier context-hook observation.
- Traceline records each summary request's full reported usage, including partial or
  unusable replies, and shows its estimated cost separately in the footer as
  `summaries $0.001 extra`. Tiny charges stay visible, and missing usage stays unknown.
  Costs restore even when new summaries are disabled; late replies cannot write into
  a replacement session. Pi's own session total stays unchanged.
- Traceline headlines say more when space is short. A deleted local branch reads
  `deleted branch docs`, not `deleted docs`; a remote deletion stays `deleted origin/docs`
  because the remote ref may be a tag. A crowded headline drops the tidy-up first, so
  `committed a4f21c9 · deleted branch docs` keeps the commit, and a dim `+1` says what
  it left out. A fact too long to show no longer takes a shorter one down with it.
- Traceline highlights commands inside assignments: `PR_URL=$(gh pr create …)`
  bolds `gh`, not `pr`. Wrapping keeps assignments with their command; cutting
  drops separate assignments so the command stays visible. `mktemp` counts as setup.
- `npm run typecheck` now covers the bash-corpus scripts.
- The commands behind a headline stay readable. A command that earned a record is
  never cut below 24 columns (or shown whole when shorter), the other commands give
  way first, and a row wraps past a long command to reach it. A command cut to fit
  behind a headline is cut in its own text, never in the headline or its `$`.

- Traceline summaries (experimental, off by default). With `"summaries": true` in your
  own `~/.pi/agent/pi-traceline.json`, a command that had to be cut or wrapped gets a
  `≈` line with a model's gist of it, and a cut thinking preview shows its gist. A gist
  is a lighter grey than the command's arguments and wraps rather than being cut.
  `openai-codex/gpt-6-luna` by default, or `{ "model": "provider/id" }`. Gists are asked
  for in batches once rows settle and saved in the session, so saved gists restore
  without another request. A project file cannot turn summaries on.

- Traceline shows extension notices as trace rows. A custom message or custom entry
  that an extension puts in the chat (a subagent's question or result, a supervisor's
  reply, a watchdog warning) was Pi's padded purple block between the trace lines;
  with reasoning hidden it is now one row, `[subagent] worker needs a decision`, in
  the block with the tool calls around it. The row reads a `summary` the extension
  put in the message's `details`, else the first line of the extension's own collapsed
  rendering without its key hint (status words keep their colour), else the first line
  of the text the model read; a message with model-facing text carries the usual char
  cell. Click or Ctrl+O opens the extension's own block, Ctrl+T leaves it to Pi. No
  per-extension code: the rule applies to every registered message and entry renderer
  and to Pi's default block.
- Traceline's record vocabulary is plain data in `extensions/pi-traceline/vocabulary.ts`.
  An entry names its commands, the options it requires or rules out, its output
  patterns, and examples of real output with the records they must yield; the test
  suite runs every example. Adding a command means adding an entry. No record changes.
- Add your own outcomes. A `vocabulary` list in `~/.pi/agent/pi-traceline.json` or a
  project's `.pi/pi-traceline.json` (unless you told Pi not to trust the project) adds entries in the same format, replaces
  a built-in by reusing its id, and `disableVocabulary` turns entries off. Other
  extensions send entries on Pi's event bus (`traceline:vocabulary`). An entry loads
  only when each of its examples yields exactly its records; anything wrong shows as a
  notification naming the file or extension and the entry, and the rest still loads.
  Your entries read command output only: silent successes stay built in.
- `scripts/dev/bash-corpus/draft-vocabulary.ts` drafts an entry for one command from
  your own session history with a model (`openai-codex/gpt-6-luna` by default). A draft
  passes only when its examples hold and each one is copied from a real result; the
  script retries with the problems, then reports where the draft fires across all your
  results. `--list` shows frequent commands no entry covers, and `extract-results.mjs
  --all` harvests every bash call for tools beyond git, gh and npm.

- Internal code is simpler across all four extensions. Boundary parsing is narrower,
  single-use helpers and unused exports are removed, and tests cover behaviour through
  Pi's SDK and domain interfaces.

## 0.17.0 (2026-10-17)

- Traceline records more of what a session changes in git: `created worktree fix`,
  `created branch fix`, `rebased fix`, `deleted fix, origin/fix` for a branch deleted
  locally and on the remote, `removed worktree ./wt`, and `opened #14` for
  `gh issue create`. Each comes from git's or gh's own success line, except a
  worktree removal, which succeeds silently and counts only when it is the last
  command and nothing could have skipped it.
- Traceline stops claiming outcomes it had not proved: `npm publish --dry-run` and
  `git push --dry-run` no longer read as published or pushed, `git fetch` tag lines
  next to a `git remote set-url --push` no longer read as a push, a command named
  inside quotes or a comment (`echo 'git commit'`) no longer counts, and
  `exit 0; gh pr merge 87` or `set -n; gh pr merge 87` no longer read as merged.
  A merge checked with `gh pr view` in a different `--repo` no longer counts either.
- A silent merge behind an assignment (`GH_TOKEN=$(gh auth token) gh pr merge 755`)
  and a merge checked after a heredoc now read as merged.
- Development and tests now run on Pi 1.3.0. The minimum supported Pi is unchanged.
- Cachemire's model-switch estimate follows Pi 1.3, which drops the previous model's
  thinking instead of sending it to the new model as text. On older Pi the estimate
  still counts that text.
- Cachemire expects a thinking-level change on direct OpenAI GPT-6 models with an API
  key to keep the cache, as Pi 1.3 now sends it. It no longer reports that hit as a
  surprise. With Sign in with ChatGPT, Pi still changes the request-level effort, and
  Cachemire still expects a break.

## 0.16.0 (2026-10-16)

- Traceline failed rows say why. The suffix carries a failure fact in the error
  colour, read from the result the model received: `exit 2`, `timeout 30s`,
  `aborted` for bash, `no matches` for a lone `rg`/`grep` that exited 1 in silence,
  the thrown error's first line for a `codemode` script (`ReferenceError: paths is
  not defined`), and the last line of the error for any other tool. The fact takes
  the size cell's place below the warning threshold, and is capped at 40 columns or a
  third of the row.
- Traceline wraps a long compound bash row at command boundaries instead of shortening
  every command to a bare name. Five `rg` calls in one command used to read
  `rg -… rg -… rg … rg …`; they now continue on rail-only lines under the first
  command, up to four lines, with the size cell on the first. The leading `cd` is
  shortened to its final directory before any command loses a character, also when it
  stands in front of a single command, so a worktree path can no longer eat the row.
- Traceline shows a `codemode` script's ledger by default: one line per nested call,
  folded like ordinary rows (sibling reads into one dir line, paged reads into one
  range list, identical calls into `×N`), with a nested failure's reason and
  `cancelled` in the suffix, and ledger bash lines fitted like top-level ones. A
  ledger past 12 lines after folding starts folded; `revealLedgers` and
  `ledgerMaxLines` in the family config change both. The composed row's colour is per
  member: a script that died on one nested `edit` reads red `codemode`, neutral
  `read · write`, red `edit ✗1`, instead of painting every member red.
- Traceline's edit and write rows are one short line again: `edit ./src/price.ts +1 -1`.
  Since 0.12.0 they had pulled in the diff or file preview Pi draws under the header,
  which hid the change count and left the full path. The preview stays in the
  expanded row.
- Traceline keeps every command visible in a long compound bash row. A row that
  overflows now shortens each command instead of cutting out the middle, so
  `cd … && git add && pnpm lint && pnpm typecheck` no longer hides the lint and type
  check. Leading `cd` targets print relative to the working directory, and a `cd`
  into a subdirectory of the previous row's folds to `cd ⋯/sub`.
- Test, type-check, lint and format runs lead with their outcome when the output
  carries a summary: `passed 1731 tests`, `failed 2 of 1731 tests`,
  `found type errors`. Each run gets its own result, so three runs of the same 17
  tests read `passed 17 tests`, not 51, and a before-and-after comparison reads
  `failed 1 of 2 tests · passed 2 tests`. A Vitest run whose test file failed to
  load reads `failed 1 of 5 test files`, not a pass. A command that exits 0 while
  its output reports a failed check (`pnpm test | tail -5`) gets a warning bullet
  instead of a success bullet.
- Development and tests now run on Pi 1.2.0 instead of 0.87.1. The six contract
  checks that failed on current Pi are re-pinned, and the minimum supported Pi is
  unchanged. On Pi 1.x, Traceline's Drill viewer shows JPEG and other non-PNG images
  on kitty-protocol terminals again, using Pi's own converter.
- Traceline shows what a `codemode` script did instead of its source: the nested calls
  fold by tool with counts, paths and namespaces (`codemode 7 calls · read ×6 ✗1 ./docs/ ·
  $ find`), a nested failure inside a completed script wears a warning `✗N`, output cut by
  codemode's cap wears `trimmed`, and a slow script names the nested call that explains
  its wall time. The row is an aggregate: click it in fullscreen mode to reveal a ledger
  with one line per nested call, its duration and, for calls made in this session, its
  result size; the drill pager shows the complete script, the ledger and the output. Any
  tool that calls tools through Pi's `ctx.executeTool()` gets the same rows. Requires Pi
  0.99 for the nested-call record; older Pi shows the native row.

## 0.15.3 (2026-10-09)

- Running status uses Pi's selected accent, including the terminal-derived `system`
  theme. Cachemire and Meantime recolour existing notices, ledgers and clocks when
  the theme changes. Historical facts, column alignment and widget positions stay
  fixed. [#152](https://github.com/tmustier/pine-of-glass/pull/152)
- Simplify shared text and widget state, remove redundant role maps and swallowed
  typed-API errors, and test theme changes through real Pi components and SDK-created
  ledgers. Refresh README colour guidance and live captures.
- This is a theme fix, not a full Pi 1.1 compatibility release. The separate risk
  to non-PNG kitty-protocol previews remains; see the
  [release notes](./docs/releases/0.15.3.md).

## 0.15.2 (2026-10-01)

- Cachemire no longer calls the target model's cache cold on a model switch. The
  previous model's prefix cannot carry over, but the target may have its own cached
  prefix. The clock shows an estimated next-prompt size and the in-flight notice
  leaves cache reads unknown until provider usage arrives. The target-token estimate
  remains heuristic; this release does not correct large size errors. [#150](https://github.com/tmustier/pine-of-glass/pull/150)

## 0.15.1 (2026-10-01)

- Cachemire and Meantime keep their live clock widgets in fixed positions above the
  editor. Ticking one clock updates its mounted component instead of replacing its
  widget, so the two lines no longer swap places while the agent runs. Idle clocks
  remain hidden. Tested together in a live Pi session with Anthropic OAuth.
- Lint rule POG013: tests may not assert the absence of an external tag by literal; a
  producer rename leaves such a check passing vacuously (the pi-codex-conversion 3.0.40
  `<skill_catalog>` rename would have slipped past one). The three existing checks now
  assert against the parser's own output.

- Contextimate reads the `<skill_catalog>` section `pi-codex-conversion` 3.0.40 injects
  per turn; the skills row no longer vanishes after the first turn with the catalog
  counted as runtime prompt. The installed-adapter contract test runs again.

## 0.15.0 (2026-09-28)

- Contextimate's startup breakdown is available to other extensions as plain data:
  `contextReport(pi, ctx)` from `extensions/pi-contextimate/report.ts` returns the model,
  heuristic, total, each section's characters and estimated tokens, the skills in the skill
  index and every tool with whether it is active. It counts Pi's current system prompt with
  the panel's heuristic and your `pi-contextimate` config. The panel is unchanged.
  [#140](https://github.com/tmustier/pine-of-glass/pull/140)

## 0.14.1 (2026-09-28)

- Traceline no longer freezes Pi for seconds whenever the transcript refreshes (startup,
  resume, `/clone`, Ctrl+O, theme or cell-size changes). Each tool row's one-line
  invocation was captured at 10,000 columns; captures now run at 256 then 1,024 columns,
  verified by a wider check render, with unchanged output. Collapsed thinking previews
  also reuse their truncated label, so fullscreen keystrokes and scrolling no longer
  re-truncate every preview. On a resumed 321-call session, startup CPU fell from 21.6 s
  to 5.3 s and a whole-transcript refresh from 18.8 s to 2.4 s. Thanks to Stepan Mazurov
  ([@smazurov](https://github.com/smazurov)).
  [#129](https://github.com/tmustier/pine-of-glass/pull/129)
- Contextimate no longer searches the whole transcript on every redraw when its panel has
  nowhere to attach, for example with `quietStartup`, which kept a CPU core busy on long
  sessions. Reported by Nico Bailon ([@nicobailon](https://github.com/nicobailon)).
  [#135](https://github.com/tmustier/pine-of-glass/pull/135)
- Contextimate counts the prompt the latest run sent, so skills an extension such as
  `pi-skill-gate` hides are no longer counted, and it reads a skill index moved out of
  Pi's `<skills>` section. Reported by [@punk-dev-robot](https://github.com/punk-dev-robot).
  [#136](https://github.com/tmustier/pine-of-glass/pull/136)

## 0.14.0 (2026-09-28)

- Contextimate measures tool outputs from the provider's own prompt counts. When two
  responses reuse one cached prompt, the prompt grew by exactly the replayed response
  plus the tool results, so those tool results are counted at that growth instead of
  characters ÷ 4. Dense output such as a binary dump no longer lands in `Unattributed`:
  on the session that prompted this, it fell from 20.6k tokens to 30. Rows say
  `measured`, or the measured share. Cache misses, model changes and compaction fall back
  to the estimate. [#131](https://github.com/tmustier/pine-of-glass/pull/131)
- Contextimate's `Total harness` uses the first request's measured prompt when every later
  request provably reused it, and shows the estimated rows beside it
  (`measured · rows ~17.2k`). [#131](https://github.com/tmustier/pine-of-glass/pull/131)
- Contextimate's OpenAI estimates are recalibrated for every OpenAI model. Live counts
  were identical on GPT-5.5, GPT-5.6 and GPT-6, so GPT-6 did not change the tokenizer.
  [#132](https://github.com/tmustier/pine-of-glass/pull/132),
  [#133](https://github.com/tmustier/pine-of-glass/pull/133):
  - text uses ÷ 4.4 instead of ÷ 4, the median across 96 local instruction files
  - tools are rendered as the TypeScript-style declarations OpenAI shows the model, then
    counted with the `o200k_base` pre-tokenizer pattern; realistic tool sets land within
    2.3% median (7.7% p90) against 424 provider-counted tools, where the old formula
    was 26 to 40% low
  - direct OpenAI and Azure Responses routes use the same estimates; they were not
    probed separately
- Contextimate keeps its token column readable on narrow terminals: labels shrink to
  the widest label and detail text wraps under the token column.
  [#130](https://github.com/tmustier/pine-of-glass/pull/130)

## 0.13.0 (2026-09-26)

- Cachemire times direct Anthropic cache expiry from the provider's response start
  and allows the 10s grace measured in live probes: 5-minute entries serve reads until
  310s and 1-hour entries until 3,610s. Sends inside the grace no longer show a false
  `ttl` warning. Restored sessions fall back to the request time because Pi does not
  save the response start. MiniMax and Bedrock are unchanged. Method and results:
  [`docs/cache-anthropic-ttl-audit-2026-09-26.md`](./docs/cache-anthropic-ttl-audit-2026-09-26.md).
  [#127](https://github.com/tmustier/pine-of-glass/pull/127)
- Cachemire no longer reports a false `history` break after an aborted turn on Claude
  models that carry an effort-only message (Fable 5.1, Opus 5 and 5.5). On direct
  Anthropic, Bedrock Converse and OpenRouter `anthropic/*`, history is compared only
  through the previous request's last cache marker; other routes still compare the
  whole history. [#127](https://github.com/tmustier/pine-of-glass/pull/127)
- Cachemire applies OpenAI's documented 30-minute cache minimum to GPT-6 Sol and Luna
  on direct OpenAI and Codex Responses routes, as it already did for GPT-6 Astra.
  [#125](https://github.com/tmustier/pine-of-glass/pull/125)
- Cachemire can record its in-flight break warnings for later audit. With
  `"debug": true` in `~/.pi/agent/pi-cachemire.json`, each displayed warning writes a
  non-context `cachemire-warning` session entry holding only the cause kind, so it can
  be compared with the billed response that follows. Warnings display as before when
  debug is off, and no markers are saved.
  [#126](https://github.com/tmustier/pine-of-glass/pull/126)
- Development: contract tests pin Pi's `after_provider_response` ordering and its
  Anthropic cache-marker placement around effort messages. Cachemire's clock fields
  are renamed to `*RefreshedAt`, and six test-only `internals` exports are removed.

## 0.12.1 (2026-09-21)

- Require Pi 0.86.0 or later and support its revised extension lifecycle and prompt
  structure. [#123](https://github.com/tmustier/pine-of-glass/pull/123).
  Contextimate reads Pi's structured project context and skill wrappers, including
  the Codex skill index.
- Cachemire and Meantime distinguish user-initiated agent calls from Pi's background
  cache warming. Cachemire restores persisted `cache_warm` usage into its ledger and
  lineage, labels warm calls separately, preserves compaction boundaries, and keeps
  cache fingerprints and observed retention windows when rebuilding a session.
- Traceline reuses Pi's converted image only when its source data and MIME type still
  match the current image block, avoiding stale pixels during streaming replacement.
- Development: installed-Pi contracts follow the Pi 0.86 APIs, and real-Pi smoke tests
  invoke the linked CLI directly so an isolated test home cannot break a user shell
  wrapper's runtime path.

## 0.12.0 (2026-09-10)

- Cachemire lets the bill outrank the payload for thinking-effort changes.
  [#119](https://github.com/tmustier/pine-of-glass/pull/119),
  [#120](https://github.com/tmustier/pine-of-glass/pull/120). A later-loaded
  extension (for example `pi-codex-conversion`'s append-only `configuration_update`
  for GPT-6 Astra) can rewrite a request after Cachemire has read it, so billed
  effort-to-effort changes on a route (provider, API and model) now decide what
  Cachemire expects from that route for the rest of the process:
  - a hit on an effort the route has never billed silences the stale clock and the
    in-flight claim for later changes there, and says so once
    (`cache held · … · effort low → high kept the prefix warm on this route`)
  - a hit on a previously billed effort proves nothing: providers keep a warm entry
    per effort, and a return within retention reads that entry back
  - a miss the payload attributed to thinking reinstates the expectation, but only
    while the previous window still promised a warm entry (an Anthropic TTL not yet
    reached, an OpenAI 30-minute minimum not yet passed). After that, eviction
    explains it as well, and the cause says so (`(also 30m minimum passed)`)
  - on a contract-neutral Anthropic route (Claude Fable 5.1) the effort change is
    still named on a miss instead of `unknown`, so the bill can overrule the
    contract there too
  - the level a change is measured from, and the efforts already billed, come from
    the active path's persisted thinking-level entries on start and on every branch
    switch, since Pi restores neither on `/tree`
  On/off toggles stay material. The `/cache` ledger names the change on hit rows.
  `predictBreak` and the session economics helpers moved to
  `extensions/pi-cachemire/economics.ts`.
- Cachemire no longer marks direct Anthropic Claude Fable 5.1 cache state stale when
  its thinking effort changes. [#118](https://github.com/tmustier/pine-of-glass/pull/118).
  Live Pi 0.85.1 calls retained the full prior prefix, and Pi's built-in model record
  declares its mid-conversation effort protocol (`supportsMidConvoEffort`). GPT-6 Astra
  remains a real mutation in stock Pi 0.85.1 because Pi changes request-level effort
  instead of appending OpenAI's cache-safe `configuration_update` item; the billed
  verdict above covers extensions that append it.
- Contextimate shows the skill index again in Codex-dialect sessions.
  [#116](https://github.com/tmustier/pine-of-glass/pull/116). Pi omits
  `<available_skills>` once `read`/`bash` are swapped out, and the compact
  `<skills_instructions>` list that `pi-codex-conversion` injects per turn is now
  parsed into the usual `Skill frontmatter` row. Pinned by a contract test against
  the installed adapter.
- Traceline keeps continuation lines from native tool-call renderers in compact
  summaries. [#112](https://github.com/tmustier/pine-of-glass/pull/112). A `Ran`
  header followed by a command now shows `Ran · command`, without tool-specific
  adapters. Expanded calls and results stay native.
- Development: the repo now lints with Oxlint and a vendored copy of
  [anti-slop](https://github.com/dmmulroy/anti-slop) (`tools/oxlint/anti-slop`,
  `.oxlintrc.json`), fed into the existing agent-lint baseline as shrink-only debt.
  [#115](https://github.com/tmustier/pine-of-glass/pull/115),
  [#117](https://github.com/tmustier/pine-of-glass/pull/117).
  `--update-baseline` only prunes. `oxlint`, `@oxlint/plugins` and `oxc-parser` are
  development-only dependencies; run `npm run link-pi` after `npm install`.
- Development: tests specify behaviour through public interfaces.
  `tests/harness/extension-host.ts` hosts an extension through Pi's SDK with a recorded
  UI (and accepts a pre-populated session to resume); Meantime's opt-in specs and
  Cachemire's nested-session and thinking-evidence specs use it. Traceline's
  nested-session ownership is a real-terminal smoke (`test:smoke:nested`). The
  test-only `internals` exports may no longer grow (POG012).
- Development: `no-shape-in-symbol-names` is on; tool payload builders are named for
  their role (`ToolDefinition`, `toolPayload(tool, format)`). `no-runtime-typeof`
  guards the reviewed pure modules, now including `_lib/forecast.ts` and
  `_lib/heuristics.ts`; forecast messages carry a declared content type and config
  denominators are validated once, at parse time.

## 0.11.0 (2026-09-08)

- Traceline: click a tool trace or reasoning run in fullscreen Pi to expand or
  collapse it. Folded tool groups reveal on click and refold from the glyph; native
  reasoning clicks stay independent. Works with selection, resize, Drill and reload.
  [#108](https://github.com/tmustier/pine-of-glass/pull/108).
- Traceline caches tool rows and shared layout work, keeping unrelated history cached
  during streaming instead of repainting every row. Based on
  [#106](https://github.com/tmustier/pine-of-glass/pull/106) by Alexey Bagno
  ([@swit33](https://github.com/swit33)); integrated as
  [#113](https://github.com/tmustier/pine-of-glass/pull/113). In a live Pi 0.85.1
  soak streaming 120 tool rows, pi's CPU time per row fell from about 0.23 s to
  0.06 s and the peak sample from 40% to 9%.
- Traceline reuses thinking previews across component rebuilds instead of parsing
  unchanged reasoning repeatedly. Thanks to Alexandre Stahmer
  ([@astahmer](https://github.com/astahmer)) for
  [#104](https://github.com/tmustier/pine-of-glass/pull/104). Integration preserves
  native reasoning clicks and refreshes previews on same-length final replacements.
- Traceline keeps the parent pane's Ctrl+T listener and TUI handle when a
  subagent child starts and ends in the same process. Rails still toggle after
  the child exits. Thanks to Ben Tang ([@0xbentang](https://github.com/0xbentang))
  for [#105](https://github.com/tmustier/pine-of-glass/pull/105).
- Cachemire recognises GPT-6 Astra's documented 30-minute cache minimum on direct
  OpenAI Responses and Codex routes after a reported cache read or write.
  [#109](https://github.com/tmustier/pine-of-glass/pull/109).
- Cachemire follows Cerebras's all-model retention policy after a confirmed cache read:
  a 5-minute minimum, unknown state between the bounds, and a 1-hour maximum.
- Require Pi 0.85.1 or later. Cachemire now uses Pi's native Moonshot and Together
  cache-read accounting, removing its provider-stream wrapper.
  [#111](https://github.com/tmustier/pine-of-glass/pull/111).
- Refresh native bash-renderer and chat lifecycle contracts. Ctrl+T preserves rows in
  regular and fullscreen modes; genuine rebuilds still restore anchored family lines.

Contributor commits from #104, #105 and #106 are preserved in the merge history.

## 0.10.2 (2026-08-22)

- Cachemire keeps live request fingerprints across Pi hot reloads, allowing the first
  post-reload miss to identify changed tool schemas and other prompt-prefix mutations.
- Meantime no longer estimates live tok/s from streamed thinking text, whose
  relationship to reasoning tokens varies by provider. Live rate appears only while
  writing, calibrated from visible writing chars and non-reasoning output tokens.
- Traceline no longer replaces the TUI's `requestRender` method. It discovers new rows
  after Pi lifecycle events, captures write pre-images through `tool_call`, and uses
  Pi's stable TUI reference only to request redraws.
- Traceline no longer enables or parses terminal mouse reporting in drill mode.
  Drill remains keyboard-only, while Pi and the terminal retain control of
  scrolling, selection, links and fullscreen mouse handling.

## 0.10.1 (2026-08-06)

- Traceline works with Pi 0.84's stable TUI reference. Its delayed render hook now
  wraps the shared renderer prototype instead of assigning through Pi's proxy, avoiding
  a recursive `requestRender` call that crashed Pi at startup. The hook follows runtime
  switches between regular and fullscreen mode.
- Contextimate adds measured visible-text profiles for Gemini, Kimi, GLM, Cohere,
  Grok, DeepSeek and Qwen. Explicit, verified model IDs use the new profiles; dynamic
  and unverified variants keep the generic estimate or fallback.

## 0.10.0 (2026-08-05)

- Cachemire now forecasts model switches in the target model's tokens and prices. It
  keeps the estimate stable while Pi sends the request, then replaces it with the
  provider's billed result. Provider, model and wire API now form the cache identity,
  so changing routes cannot reuse an incompatible baseline. Switching back can recover
  a still-warm entry when the recorded route, retention window and session history all
  support it.
- Cachemire now shows cache warnings only when they can help you act. It waits for
  evidence that a cache entry exists, warns near a known retention boundary, and says
  when compaction, a thinking change or a model switch may force a rewrite. Unknown
  routes and unexplained misses stay unknown. Rewrite estimates use the previous billed
  prompt as their baseline.
- Cachemire adds evidence-backed retention rules for Anthropic, OpenAI and OpenAI Codex,
  MiniMax M2.7, supported Bedrock Claude models, Groq GPT-OSS and supported Cerebras
  models. Generated policy docs now come from the same registry as the runtime. It also
  recovers cache reads that Moonshot and Together report as top-level
  `usage.cached_tokens`. Fixes #25.
- Contextimate now separates exact retained reasoning from the remaining accounting
  gap. The gap is labelled `Unattributed`; uncovered summaries remain estimated as
  `Thinking summaries`; opaque signatures never become token estimates. Retention
  follows the measured policy for each supported Claude and GPT family. Impossible
  historical attribution is rejected against Pi's exact prompt total.
- Contextimate now handles model switches without mixing token currencies. Before the
  new model responds, it labels the exact total in the previous model's tokens and
  withholds incompatible percentages. It also recognises Claude 4.7 and later tokenizer
  profiles across supported routes, while keeping tokenizer choice separate from each
  provider's wire format.
- Traceline now folds identical compact tool calls from one assistant step into one
  counted `×N` row. The fold combines result sizes, keeps the worst status and acts as
  one target in drill mode. Calls from separate steps remain separate.
- Traceline can infer `merged PR #N` when a successful terminal `gh pr merge <number>`
  returns no text. A same-row `gh pr view --json state` check remains the reliable way
  to distinguish a queued merge from a landed one.
- The Contextimate token checker now supports Anthropic, OpenAI, Gemini, Vertex AI,
  Bedrock, Kimi and Z.AI. Live checks now require `--provider`, because the payload shape
  alone may not identify the service. The prefix probe also rejects results from a
  different provider or model than the one requested.

## 0.9.1 (2026-07-27)

- **Cachemire: follow the selected branch after `/tree`.** Cachemire now records
  which session branch each billed provider request used. It compares the next
  request with the selected branch's last billed prompt and accepts freshness only
  from later requests with a compatible provider, model, cache window and prompt
  structure. Returning to a warm branch works without letting an incompatible
  sibling make it look younger. Restored sessions rebuild every branch's baseline
  from saved provider usage and avoid freshness claims that need missing
  request-time evidence.

## 0.9.0 (2026-07-27)

- **Traceline: the peek pager is now the fidelity surface.** Everything the model
  saw, the reader can see under alt+t (design language §9.13):
  - A tool with no call renderer of its own (papercut, MCP tools, most extension
    tools) shows its complete arguments as aligned `key  value` rows instead of a
    bare tool name: keys dim in one column, string values verbatim with wrapped
    continuations hanging at the value column, nested objects as indented JSON.
  - An image result always shows a fact line (`image · png · 1044×646 · 65.6k
    bytes`); on kitty/iTerm2-capable terminals the pixels render inline, mirroring
    Pi's native tool row (`showImages` honoured, Pi's kitty PNG conversions reused).
    Images are atomic under scrolling: a partially visible block shows a dim
    `scroll to view` hint, never a sliced escape sequence, and pager-allocated
    kitty image ids are deleted on close.
  - A result that provably is code renders as code, ink-only: a read whose path
    names a code language gets Pi's own theme-derived syntax highlighting, a dim
    line-number gutter counting from the call's offset, a language cell on the
    result label, and wrapped lines that hang under the code's own indentation. A
    bash command that is one plain `cat`/`sed`/`head`/`tail`/`bat` of a single
    code file earns the same ink without the gutter; anything less certain stays
    plain.
- **Traceline: image results wear an honest trace fact.** A trace row whose result
  carries an image shows a dim `png 1044×646` in the size cell's berth (§9.7)
  instead of a misleadingly tiny text-only character count.
- New contract suite `pi-pager-seams` pins every Pi seam the pager piggybacks on
  (read image blocks, `convertedImages`, `showImages`, the kitty PNG guard, the
  bare-name call fallback, the highlight exports, the pi-tui image API), and a new
  real-Pi smoke (`npm run test:smoke:pager`) proves the argument grammar, image
  fact line, offset gutter and live syntax ink end to end.

## 0.8.5 (2026-07-25)

- **Tests: keep Contextimate render goldens portable.** Golden prompt counts now use
  a fixed fixture home, so they remain stable across developer home-directory lengths.

## 0.8.4 (2026-07-23)

- **Cachemire: use the last pre-compaction prompt for cache-reuse shares.** The
  post-compaction notice now reports the provider cache read as a share of the last
  normal agent prompt before compaction, rather than dividing the new prompt's uncached
  count by the new prompt total. It names that earlier cache lineage explicitly and
  keeps the new prompt's uncached count separate: `reused 17.9k of the last
  pre-compaction 173.9k prompt (10%) · processed 21.2k uncached`. Fixes #51.

## 0.8.3 (2026-07-22)

- **Cachemire: isolate interactive-session state.** Nested headless Pi
  `AgentSession`s can load the same extension in the interactive process; their
  lifecycle and provider events no longer overwrite the root session's ledger,
  cache clock or model metadata. Reported in #44 and contributed in #45 by
  @0xbentang (Ben Tang).
- **Traceline: keep wide-grapheme cuts on the exact alignment grid.** The v0.8.2
  overflow fix safely dropped a grapheme that crossed a truncation boundary but
  could leave that row one column short. Vacated cells are now padded so related
  rows retain identical ellipsis and right-edge columns. Independently reported
  and contributed in #43 by @KorenKrita.

## 0.8.2 (2026-07-20)

- Fix a crash when a truncated row contained a wide grapheme near the cut.
  `middleTruncate` (shared by Traceline's thinking previews and every fitted
  family row) counted characters against a terminal-column budget, so a 2-column
  grapheme such as an emoji could push the rendered line one column past the
  terminal width and Pi's render guard exited the session. Cuts are now measured
  in columns and a grapheme straddling a cut is dropped from that side, leaving
  the row one column short rather than one over (design language §9.8).

## 0.8.1 (2026-07-18)

- Fix `pi-traceline` so `Ctrl+T` remains decisive after `Ctrl+O` expands every
  tool row. Traceline now collapses Pi's global tool expansion before passing
  the same keypress to Pi's native reasoning toggle, so returning to hidden
  reasoning restores the one-line trace instead of leaving rows pinned open.

## 0.8.0 (2026-07-17)

`pi-traceline` adds drill mode: inspect one tool call without expanding
all tool output and without moving the transcript.

- Press `Alt+T` (configurable via `drillKey`, or run `/drill`) to number the
  visible tool rows in place. Each row's rail becomes its number at identical
  width, so nothing reflows; `1` is the most recent call and a folded read run
  is one number. A two-line hint bar replaces the editor and restores its draft
  on exit.
- Type a number (or press `enter`) to open that call in a full-screen pager
  showing its trace lines, complete invocation and complete result. `j`/`k`
  scroll, `h`/`l` move between rows without closing, and `esc` returns to the
  numbered transcript exactly as it was. The common case is two keys:
  `Alt+T`, then `1`.
- Press `p` to expand or collapse the selected row using Pi's native tool row.
  Expanded rows now also render natively outside drill mode, so Pi's `Ctrl+O`
  tool expansion works under Traceline.
- The mouse wheel moves the selection or scrolls the pager. Mouse reporting is
  active only inside drill mode and always turns off on exit;
  `"drillMouse": false` opts out.
- Drill mode owns only its documented keys. An unrecognized modifier chord,
  such as `Option+Up` or `Ctrl+C`, exits immediately without consuming the
  input. Pi restores the editor synchronously, so the same keystroke reaches
  its normal handler. This lets `Option+Up` open queue-edit mode in extensions
  such as `pi-queue-steer` with one press instead of dying in Traceline.
- On macOS, Alt-letter shortcuts require the terminal to send Option as Alt.
  Ghostty supports `macos-option-as-alt = left`; cmux requires this in its
  managed Ghostty config (or Terminal settings), followed by
  `cmux reload-config`. Right Option remains available for character
  composition. `/drill` remains a configuration-free fallback.

## 0.7.0 (2026-07-16)

New extension: `pi-meantime` (experimental, issue #26) answers "where did the
time go?" pi's footer counts elapsed time; meantime decomposes it, in the same
loop-economics voice as cachemire (`◍`) with wall-clock milliseconds as the
currency. Design language grows a family row, latency/rate number grammar, and
§10 (tempo facts: measurement honesty, segments, surfaces).

- Meantime is feature-flagged off by default while its experimental UX settles.
  Set `"enabled": true` in `pi-meantime.json` to opt in; otherwise its entrypoint
  registers no hooks, timer, widget, notices, or `/pace` command.
- A live tempo line above the editor names the current phase of the wait
  (`waiting`, `thinking`, `writing` with a `~tok/s` estimate from streamed
  chars, `tools` with wall-clock and a running count) and turns warning ink
  when the wait passes the session's slow-start bar. Hidden when idle: pi
  already counts time; the widget exists to decompose an active wait.
- Anomaly notices at call resolution, judged against the session's own rolling
  per-model medians (minimum samples plus an absolute floor keep short
  sessions silent): `slow start` names prefill as cause when uncached prompt
  tokens prove it and says `cause unknown` otherwise; `slow stream` reports a
  collapsed exact rate.
- `/pace` renders the tempo ledger: per-call ttft / think / write / tools /
  total / out / exact tok/s with row notes (slow start, silent reasoning,
  overlapped tools, harness stalls), a totals row, and a session line with an
  active-vs-idle `█▒` share bar.
- Honesty rules (design language §10.1): every duration is an event-boundary
  observation from this process; TTFT is one number on purpose (the
  network/queue/prefill split is not observable); resolved tok/s is exact
  provider usage over the observed stream span while live rates wear `~` and
  self-calibrate chars-per-token from resolved calls; silent-reasoning calls
  omit the rate when hidden generation has no observable start boundary; a
  silent pre-text gap is `waiting` until usage proves reasoning
  (`wait incl. silent reasoning`); parallel tools report the interval union
  with overlap noted, never a sum, and the live tool clock excludes harness gaps;
  the harness gap is only claimed when a next request bounded it; mixed-model
  ledgers mark transitions instead of labelling every row as the current model;
  restored sessions are not retro-timed.
- Shared plumbing: cachemire's durable-anchor chat-line machinery (append,
  clear-hook re-attachment, notify fallback) moves to `_lib/chatline.ts` and
  both extensions use it; `_lib/fmt.ts` gains `formatLatency` (one-decimal
  seconds under 10s, duration grammar above) and `formatRate`.
- `pi-traceline` now folds consecutive reads of sibling files (the same exact
  directory) into one row: the shared directory prints once, then the basenames
  follow with their line ranges, the call count and combined size on the right.
  A long file list wraps at file boundaries onto rail-only continuation lines
  instead of truncating basenames away. A file whose combined result reaches the
  warning size threshold keeps its own row (still folding its own pages) and
  splits the run, as an error row already did, so ballooned reads stay visible
  in the size column. Ctrl+T's expanded view still shows every individual call.
- Collapsed thinking previews flatten each adjacent thinking run to one line.
  Every non-empty fragment appends with a ` · ` separator, regardless of source
  newlines or Markdown paragraph boundaries. Width fitting middle-truncates the
  line so both its opening context and newest thought survive. The installed-Pi
  contracts track the one native label per adjacent thinking run introduced in
  Pi 0.80.8.
- Internal: the write pre-image snapshot and diff-stat parsing moved from
  `pi-traceline`'s `index.ts` into `write-diff.ts`; no behaviour change.

## 0.6.2 (2026-07-14)

- Fix a `pi-traceline` startup hang when a resumed session contains an empty or
  whitespace-only thinking block.
- `pi-traceline` now keeps every reasoning line visible in collapsed thinking
  previews instead of replacing multiline reasoning with a first-line summary
  and line count. A blank source line remains one blank display line, including
  the common two-newline paragraph boundary; longer blank runs collapse to one.

## 0.6.1 (2026-07-13)

`pi-traceline` now renders Pi's compact documentation and resource reads like
ordinary file reads.

- Paths use the same dim directory and neutral-bold filename grammar as other
  read rows, instead of colouring the whole path cyan.
- The useful `docs` or `resource` classification remains visible as dim
  apparatus, and line ranges keep their warning colour.

## 0.6.0 (2026-07-13)

`pi-traceline` now makes changed files and completed operations easier to scan.
This release also adds stricter checks for contributors and rewrites the
Traceline and Cachemire guides in plain English.

Changes include:

- edit and write rows now put `+N -M` next to the file name. They no longer show
  a result-size cell, because that measured the confirmation message rather than
  the changed file. Line counts and file names stay together when rows truncate.
- commands that prove they changed shared state now lead with the outcome, such
  as `pushed main $ git push`. The command remains visible so you can see what
  ran. These rows hide routine result sizes unless the output is unusually large.
- support for successful PR merges where `gh pr merge` produces no useful output
  but a same-row `gh pr view --json state` check returns `MERGED`. Traceline only
  records the merge when both commands name the same PR.
- an agent coding standard and deterministic lint checks. `npm run check` runs
  the linter, TypeScript checks and all tests. No existing lint findings are
  ignored.
- shorter Traceline and Cachemire READMEs, organised around common tasks. The
  Traceline screenshot now shows inline diffs and outcome-led records.

## 0.5.19 (2026-07-05)

`pi-traceline` reclaims the width that leading shell preambles used to spend.
Dimming a `set -euo pipefail ↵ cd <dir> ↵` preamble was only half the job: dim
ink still consumes the shared truncation budget (§9.8), so the real command was
middle-truncated behind boilerplate that carries no signal. Measured on a
script-heavy session, 82% of bash rows opened with a preamble eating a median of
61 columns (two-thirds of the row); the old `cd <dir> && ` fold fired on 1 of 49
rows because it missed `set`-first, `↵`-separated forms. Design language §9.4.

- A bash row's *leading preamble run* (`set -…` hygiene, `cd <dir>`, and bare
  `VAR=…`/`export` assignments, across `&&`, `;` and `↵` breaks) is now
  reclaimed, not just dimmed. A leading `set -…` run drops outright the way the
  `(timeout Ns)` suffix does; the remaining `cd`/assignment context folds to a
  dim `⋯` when it repeats the previous bash row's, whatever separator either row
  used to write it.
- The `⋯` now absorbs the whole run and its trailing separator (`⋯ npm test`,
  not `⋯ && npm test`); it still never points across visible prose, and never
  lands on a row with no real command after it (that row keeps its context, so no
  row goes dark). A distinct context prints once, on its first appearance.
- The narrow `cd <dir> && ` detector (`CD_PREAMBLE`/`repeatsPreviousCdPreamble`/
  `elideCdPreamble`) is replaced by a quote/substitution-aware segment splitter
  (`bashPreambleRun`/`foldBashPreamble`). Validated across the 51k-invocation
  bash corpus: zero exceptions, and the crown census is byte-identical (the crown
  grammar is untouched; 2.38 crowns/row holds). Goldens regenerated to gain a
  `set`-drop + newline-preamble-fold scene mirroring the reported case.

## 0.5.18 (2026-07-04)

Click-to-expand is removed from `pi-traceline`. It shipped behind careful
guards (one-shot arming, opt-in persistence) precisely because terminal mouse
reporting steals wheel/trackpad scroll, and in practice the feature never
became usable enough to justify carrying the machinery. Ctrl+T is the whole
expansion surface.

- Removed the `traceline-click` command, the `Ctrl+Shift+O` arm shortcut, the
  `PI_TRACELINE_CLICK` env opt-in, SGR mouse parsing, the one-shot state
  machine, per-row click expansion, and the container/TUI render wraps that
  existed only to build the row-to-tool hit map.
- The raw-input listener stays for Ctrl+T key-release/repeat consumption; the
  SGR foreground/background filtering tests move to
  `tests/traceline/sgr-filtering.test.ts` unchanged.
- No visible change to trace rows; the goldens are byte-identical.
- The `pi-traceline` and `pi-cachemire` READMEs are restructured to mirror
  `pi-contextimate`'s shape: pitch, screenshots, install, use, then depth.
  Cachemire's wire-level evidence (thinking-level cache keys, cause limits and
  lifecycle trade-offs) moves to `docs/pi-cachemire.md`, linked
  from the README the way contextimate links `docs/pi-contextimate.md`.

## 0.5.17 (2026-07-04)

The audit pass: `pi-traceline` sheds dead weight and stops re-deriving block
facts. No visible change; the goldens are byte-identical.

- Block-scoped facts (§12.15/§12.22) are computed once per rendered row and
  threaded through the suffix builders, and diff-text parsing caches per row
  against the text's identity. Deriving each fact independently walked the block
  again for every fact of every row, making a single row render O(block²) in
  diff parses.
- Removed the opt-in `toolBackgrounds` native-band path (config key, env var,
  and the `rowBackground`/`shadeRow` machinery): unbanded rows have been the
  design since §12, and git history keeps the slab.
- Removed the pre-0.80 resource-container fallback from the family's chat
  detection, and the settings.json disk fallback for reasoning visibility (a
  tool row always has an assistant sibling carrying the live state).
- Folded the duplicated row assembly (single rows and folded read runs) into one
  `fitTraceRow` helper, deduplicated the boolean-flag parser, collapsed the
  tool-row render patch to a single guard, and dropped provably dead members:
  the redundant `__tracelinePatched` global, a dead type field, and `internals`
  entries no test uses.
- docs/design-language.md rewritten from a layered amendment log into the
  current-state rules, in plain English: §1 to §7 keep their numbers, panels
  gather in §8, trace rows in §9, and an appendix maps the retired §12.x
  numbers (which this changelog's older entries still cite). All live code and
  test citations updated.

## 0.5.16 (2026-07-04)

Diff cells align like numbers, not like flags, in `pi-traceline` (design language
§12.27):

- §12.22's block-scoped diff columns padded on the right, so `+2` and `+20` shared
  their sign's x but not their place values: the units digit of a small count sat
  under the tens digit of a big one, and relative materiality stopped being
  readable at a glance. Cells now right-align within their sign column (units
  under units, the sign hugging its digits); what holds one x down the block is
  each column's right edge, the blank a dropped zero side keeps (§12.13), and the
  `·` separator. Materiality reads as width: a bigger count grows leftward into
  its column.
- Records of consequence wear the ink of what they state (§12.28): each record
  fact renders bold in its own tone, success for landed state, warning for a
  forced push, while opaque audit data (a commit sha) stays dim beside its verb.

## 0.5.15 (2026-07-04)

The corpus review: quote-aware sequencing and rationed crowns in `pi-traceline`
(design language §12.25/§12.26):

- §12.20's crown-every-head rule was measured against 51k real bash invocations
  from ~1,200 local sessions (new rig: `scripts/dev/bash-corpus/`) and the census
  was emphatic: `echo` was the third-most-bolded word yet almost never the point,
  `|| true` wore 4.8k crowns, `set -euo pipefail` opened 3.2k rows bold, the
  attached `;` (`sleep 60; ps …`, 23% of rows) never started a new command, and a
  `↵` inside a quoted inline script crowned `import`/`const`/`-H`.
- Sequencing now reads the shell, not the spacing (§12.25): a token-final unquoted
  `;` sequences like the space-delimited form; operators and `↵` inside an open
  quote are data; after a `↵`, flags render headless and block keywords (`do`,
  `fi`, …) pass the crown through; heredoc bodies additionally suspend quote
  tracking.
- The crown is rationed (§12.26): `cd`/`set` preambles and `echo`/`true`/`false`/
  `printf`/`exit` plumbing render headless whenever a real command in the row
  wears a crown (selection is row-global), while a row that is nothing but
  preamble/plumbing keeps its first operative head, so no row goes dark.
  Classification reads through parentheses (`(cd …`, `… || true)`).
- Measured effect: crowns drop 28% (3.30 → 2.38 per row) and the top-40 crowned
  words become a pure command census (`git`, `python3`, `rg`, `gh`, `tmux`, …)
  with `cd`, `echo`, `true`, `set`, `done`, `const`, `-H` gone from the ranks.
  Visible text is untouched: ink only, goldens unchanged.

## 0.5.14 (2026-07-04)

A self-evident toggle needs no caption in `pi-traceline` (design language §12.24):

- pi's Ctrl+T handler appends a dim `Thinking blocks: hidden/visible` status pair
  (Spacer + Text) to the chat tail, a holdover from when the toggle's only visible
  effect was each thinking block collapsing to a label. With traceline loaded the
  flip is unmistakable (every tool row collapses to a trace line or expands back),
  so the pair is dropped inside the requestRender that announces it, before it ever
  renders. Surgical: only that exact caption at the chat tail matches; every other
  showStatus message ("Forked to new session", …) passes through untouched.

## 0.5.13 (2026-07-02)

A head must carry a word character in `pi-traceline` (design language §12.23):

- §12.20's per-command head hunt crowned the closing quote of a flattened
  `-e`/`-c` script string: `↵ '` rendered a bold white quote. A candidate head
  with no letters or digits (a lone quote, `[`, `{`) is shell apparatus: it dims,
  the command renders headless, and the head slot is consumed so a following pipe
  filter cannot inherit the crown (`↵ ' | tail -2` stays entirely dim, §12.2).
  Deliberately conservative: under-brightening is the family's bias.

## 0.5.12 (2026-07-02)

Chain heads, a right margin, and diff-stat columns in `pi-traceline` (design
language §12.20/§12.21/§12.22):

- Every command head is bold: `&&`, `||`, space-delimited `;`, and flattened `↵`
  breaks each start a new command whose head word renders bold, so
  `cd X && printf 'HEAD ' ; git rev-parse HEAD` scans as three commands rather
  than one `cd` with baggage. Pipes and redirects continue a command (`| head -3`
  is a filter and stays dim, per §12.2), heredoc bodies are inert between `<<TAG`
  and its terminator line, and failed rows tint every head error.
- The right edge is a margin, not a wall: trace rows render into a 2-column right
  inset mirroring the left gutter, and the body-to-suffix gap floor rises to the
  two spaces §5 always specified (the implementation had drifted to one). Every
  truncated row in a block still ends flush at one shared cut column; that column
  now just breathes.
- Diff stats are a table, not a phrase: within a block the `+N`/`-M` cells form
  two sign-aligned columns; a dropped zero side (still dropped as ink) holds its
  column as blank space, and the size cell pads left to the block's widest, so a
  plus-only `+18` and a minus-only `-1` land under each other instead of both
  right-aligning into the `·`, and every `+`, `-`, and separator keeps one x down
  the block.
- The README screenshot story now also ships and verifies: a
  `git add && git commit && git push` row demonstrating record facts (§12.19) and
  chain heads, plus a multiline `node -e` row demonstrating the `↵` flatten with
  middle truncation; one frame now covers folded reads, size tints, dim pipes,
  the failed row, the diff-stat table, records, and the right margin.

## 0.5.11 (2026-07-02)

Record verbs render bold in `pi-traceline` (§12.19 amended):

- 0.5.10 rendered whole record cells dim, and the facts drowned in the very wall
  they were meant to punctuate. The verb (`committed`/`pushed`/`merged`/…) is now
  bold (the trace row's white), so it pops from the dim right edge the way a bash
  head command pops from its arguments. Data and separators stay at the supporting
  grey; the size cell keeps its severity ink. Neutral bold even on failed rows: the
  fact states porcelain that succeeded.

## 0.5.10 (2026-07-02)

Records of consequence in `pi-traceline` (design language §12.19):

- Bash rows that change shared state beyond the working tree (git commit/push,
  `gh pr merge`/`close`/`create`, `gh issue close`, `gh release create`,
  `npm publish`) add verb-first record facts to the suffix:
  `committed a4f21c9 · pushed main · 0.3k ch`, `merged PR #87 · 0.1k ch`.
- Output-only honesty: a fact appears only when the command names the operation
  *and* its success porcelain appears in the result (`[main a4f21c9]`,
  `1c75c2a..50cf33f main -> main`, `Merged pull request #87`,
  `/releases/tag/v0.5.9`, `+ pkg@0.5.10`). A failed push after a good commit shows
  `committed a4f21c9` on a red row: committed, demonstrably not landed. `git tag`
  earns nothing; its success porcelain is silence.
- Facts chain in output order with the family `·` separator; consecutive same-verb
  facts merge their data (`pushed main, v0.5.9`). Overflow drops whole facts oldest
  first (records take at most roughly a third of the row); the size cell keeps the
  rightmost aligned column.

## 0.5.9 (2026-07-02)

cwd collapses to `./` in `pi-traceline` path rows (design language §12.18):

- A path under the row's cwd renders as a dim `./` plus the cwd-relative tail,
  the shell's own notation for "here": two columns instead of thirty. Paths outside cwd
  keep their tildified absolute form; the asymmetry is itself information.
- Emphasis follows §12.16 with `./` counting like `~`: alone it is a trivial root
  marker (yet always boring), while `./src/` is a meaningful shared prefix; blocks
  diverging under one `src/` dim `./src/`, blocks diverging at the repo root brighten
  whole relative paths, and lone rows keep basename-only emphasis.

## 0.5.8 (2026-07-02)

Deterministic truncation columns for `pi-traceline` (design language §12.17):

- The cut is a column: middle truncation now cuts at exact positions; the tail is a
  fixed share of the budget and truncated lines fill it exactly. The content-dependent
  snapping (tail sliding to the nearest `/` or space, head snapping back up to eight
  columns) is gone; it made every row's ellipsis land somewhere different.
- Body budgets are block-scoped: every row in a rail-fused block reserves the block's
  widest fact suffix (folded read runs count as their single `N calls · size` cell), so
  ellipses and truncated tail edges align down the block. Rows that fit simply end
  early, like prose.
- Block boundaries now respect the rendered rail: a collapsed thinking preview renders
  with a blank line above it, so it starts a new block (it previously fused, which let a
  lone row above a `Thinking:` line inherit the block's budget and truncate needlessly).

## 0.5.7 (2026-07-02)

Block-scoped scannability for `pi-traceline` (design language §12.15–§12.16):

- The result-size fact floor is now block-scoped: if any row in a contiguous trace
  block clears 100 ch, every completed row in the block shows its size cell (dim
  `0.0k ch` included) so the right-edge column stays vertically aligned; an all-tiny
  cleanup block still shows nothing. Fixes the ragged edge where diff-only rows
  crashed into the `…k ch` column.
- Path emphasis dims the *boring prefix*, not the whole directory: the block's
  common directory prefix (≥2 segments) or the row's cwd prefix, whichever is
  longer. Divergent tails, directories included, render bold, so successive edits
  under one `src/` read as `pages/…` vs `components/…` at a glance. Lone rows and
  never-diverging blocks keep the classic basename-only emphasis.

## 0.5.6 (2026-07-02)

Full-sweep traceline polish (design language §12.12–§12.14):

- No plain ink in native rows: `grep`/`web_search`/`fetch_content`/`mcp` rows demote
  every span the native renderer left unstyled to the one dim supporting grey; pi's
  deliberate accents (patterns, ranges, backticks) and bold spans survive. §12.11's
  "no prose ink in a trace row" invariant now holds for every tool.
- A fact suffix must carry a fact: results under 100 ch render no `…k ch` suffix
  (goodbye `0.0k ch` on every `mkdir`), and diff stats drop their zero side
  (`+2 -0` → `+2`, `+0 -3` → `-3`).
- Errors tint the discriminators: failed rows render verb, bash head command, and
  basename in bold error ink: a failure is more than one red glyph in a dim wall.
  Healthy rows are untouched.

## 0.5.5 (2026-07-02)

- Bold is the trace row's white (design language §12.11): basenames and bash head
  command words in `pi-traceline` now render as the L0 discriminators §2 always
  assigned them: bold `text`, the same treatment as the verb, instead of the
  terminal default, which read identically to assistant prose. Plain prose-weight
  white no longer appears inside a trace row.

## 0.5.4 (2026-07-02)

- One supporting grey across `pi-traceline` rows (design language §12.9): the muted
  bash-body level dissolved. Bash rows now speak the path-row grammar: bold `$`
  anchor, the head command word bright like a basename (`$ rm`, `$ npm` scan like
  `read file.ts`, skipping env assignments and `⋯ &&` elisions), and everything else
  (arguments, connectors, redirects, fallback argument text) at the same dim grey as
  directories, plumbing, size suffixes, and the rail.
- `middleTruncate` now replays the net active SGR state after the ellipsis (design
  language §12.10), so a cut inside a styled span no longer strands the tail at the
  terminal default: the old "accepted quirk", fixed family-wide.

## 0.5.3 (2026-07-01)

- Nest `pi-traceline` trace blocks one 2-space gutter under the prose margin
  (design language §12.8): rows now render `  ▏ › body`, so the rail reads as a
  bracket around the group instead of a border flush against the terminal edge,
  and tool machinery indents beneath the narrative line that motivated it.

## 0.5.2 (2026-07-01)

- Fix the `pi-cachemire` cache clock after aborted sends: a request that ends without
  billed usage (fast abort or error) no longer keeps the TTL anchor it claimed at send
  time; the countdown rolls back to the last billed request instead of counting a
  fresh TTL from a request that may never have touched the cache (a first-send abort
  hides the clock outright). Mid-stream aborts keep their anchor: Anthropic's
  `message_start` usage confirms them.

## 0.5.1 (2026-07-01)

- End every `pi-contextimate` view with one blank spacer line so the panel no longer
  abuts the first user message (design language §12.5).
- Make the expanded tools view readable (design language §12.6–12.7): tool names render
  bold with a short dim `scope · path` provenance (builtins collapse to `builtin`;
  origin URL / package-ref / `top-level` decorations dropped), and parameter columns
  align across the whole tools block instead of per tool.

## 0.5.0 (2026-07-01)

- Differentiate `pi-traceline` trace rows from assistant prose (design language §12):
  every trace row opens with a dim `▏` rail so consecutive tool calls fuse into one
  visible block, verbs render neutral bold with status confined to the `›` bullet
  (only failed calls tint the verb red), and bash command bodies drop one ink level to
  muted with shell plumbing and `↵`/`⋯` marks a step dimmer, anchored by the bold `$`.
- Extend the dim-directory / bright-basename path emphasis from `read` rows to plain
  `edit` and `write` rows.
- Rebuild bash trace rows from the rendered plain text (dropping pi's native bash
  syntax styling in one-line mode) so the family ink hierarchy applies uniformly.

## 0.4.3 (2026-07-01)

- Fix `pi-traceline` / shared chat-container discovery for Pi 0.80's TUI layout, where loaded resources now render in a sibling `loadedResourcesContainer` before `chatContainer`.
- Update the Pi-internals contract test to pin the new fresh-session fallback seam.

## 0.4.2 (2026-06-26)

- In `pi-traceline`, show diff stats (`+N -M`) in collapsed rows for diff-backed `edit` calls.
- Add live pre-execution snapshots for `write` calls so collapsed rows show added/removed line counts for new files and rewrites.
- Document and test the file-mutation suffix grammar.

## 0.4.1 (2026-06-20)

- In `pi-traceline`, replace collapsed `Thinking...` placeholders with `Thinking: <first reasoning line>` previews.
- Render thinking previews through Markdown and strip formatting to plain text while preserving genuine literal punctuation.
- Add hidden reasoning line counts such as `... (2 lines)` and keep adjacent thinking labels coalesced.

## 0.4.0 (2026-06-18)

- Ship experimental `pi-cachemire` in the package alongside `pi-contextimate` and `pi-traceline`.
- Make `pi-traceline` rows unbanded by default, with the previous native tool-background slab available via `toolBackgrounds` config or `PI_TRACELINE_TOOL_BACKGROUNDS=1`.
- Preserve Pi's warning/yellow treatment for read `:line-range` metadata in single and folded read trace rows.
- Update docs and tests for the calmer traceline default and cachemire package inclusion.
