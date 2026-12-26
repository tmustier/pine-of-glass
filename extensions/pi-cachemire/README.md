# pi-cachemire

> **Status: experimental.** Cachemire has been part of the `pine-of-glass`
> package since `0.4.0`. Its wording, thresholds and states may change without
> notice. Follow [Cachemire tracking issue 6](https://github.com/tmustier/pine-of-glass/issues/6)
> for updates.

Use Cachemire to understand the cache and agent-loop costs of a pi session.
Pi's footer counts input, output, cache reads, cache writes and cost. Cachemire
shows observed cache outcomes, names supported causes and warns at known retention
boundaries.

![Turn ledger lines in the transcript, a resolved break notice naming its cause (thinking changed), and the cache clock above the editor](../../docs/img/pi-cachemire-clock.png)

## Get warned before the cache expires

Cachemire stays hidden while the cache is healthy or its retention is unknown. It
appears above the input box only at a supported retention boundary, or when a change
such as compaction or a model switch puts the next send at risk. A model switch makes
only the previous model's cache entry ineligible; the target may already have a cached
prefix. Cachemire does not call that target cache cold before seeing provider usage.

<!-- BEGIN GENERATED CACHE RETENTION: policy-table -->
| Route | Retention evidence | Cachemire behaviour | Evidence source |
|---|---|---|---|
| Direct Anthropic | live `cache_control`, or Pi's restored-session retention default | activate the observed or inferred TTL after a cache read or write; the entry expires 10s after its TTL | [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [Cachemire Anthropic TTL boundary probe](https://github.com/tmustier/pine-of-glass/blob/main/docs/cache-anthropic-ttl-audit-2026-09-26.md), Installed Pi request builders and model records |
| Claude Code subscription (pi-claude-code) | live `cache_control` when the provider hands Pi its request; else the model's `promptCache` lifetime for Pi's retention tier, else the route | after a cache read or write, activate the observed TTL, or the declared 5-minute or 1-hour TTL (1 hour when undeclared, unknown for any other lifetime), plus 10s grace | [pi-claude-code request rewriting](https://github.com/earendil-works/pi-claude-code/blob/d5b5e04/src/claude-cli.ts), [pi-claude-code fork model catalogue](https://github.com/tmustier/pi-claude-code/blob/89cd61f/src/model-catalog.ts), [pi-claude-code fork request hook](https://github.com/tmustier/pi-claude-code/blob/354fcd1/src/claude-cli.ts), [Cachemire Anthropic TTL boundary probe](https://github.com/tmustier/pine-of-glass/blob/main/docs/cache-anthropic-ttl-audit-2026-09-26.md) |
| OpenAI or OpenAI Codex, GPT-5.6+ or GPT-6 | documented `prompt_cache_options.ttl` default | after a cache read or write, use the 30m minimum; then show that the cache state is unknown | [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching), Installed Pi request builders and model records |
| Direct official OpenAI API, GPT-5 below GPT-5.6 | outgoing payload contains `prompt_cache_retention: "24h"` | after a cache read, record a 24h maximum with no warmth claim before it | [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching), Installed Pi request builders and model records |
| MiniMax M2.7, global and China routes | outgoing 5-minute `cache_control` on an M2.7 model | activate the 5-minute TTL after a cache read or write | [MiniMax Anthropic-compatible caching](https://platform.minimax.io/docs/api-reference/anthropic-api-compatible-cache.md), Installed Pi request builders and model records |
| Amazon Bedrock, documented Claude 4.5 and 4.6 models | outgoing `cachePoint` with a model-supported TTL | activate the 5-minute or 1-hour TTL after a cache read or write | [Amazon Bedrock prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html), Installed Pi request builders and model records |
| Groq GPT-OSS models | automatic cache read on a documented GPT-OSS model | start or refresh the 2-hour inactivity TTL after a cache read | [Groq prompt caching](https://console.groq.com/docs/prompt-caching), Installed Pi request builders and model records |
| Direct Cerebras, all models | automatic caching with a guaranteed 5-minute TTL and a 1-hour maximum | after a cache read, claim warmth before 5 minutes, unknown state until 1 hour, then stale | [Cerebras prompt caching](https://inference-docs.cerebras.ai/capabilities/prompt-caching), Installed Pi request builders and model records |
<!-- END GENERATED CACHE RETENTION: policy-table -->

The table is generated from Cachemire's runtime policy registry. A minimum is not an
expiry, and unknown retention never earns an elapsed-time claim. Cachemire does not use
`in_memory` or an undocumented 5-minute to 1-hour OpenAI band as retention evidence.

Providers refresh a cache entry while they read the prompt, so each clock runs from
the moment the provider started responding. After Pi restarts or resumes a session,
Cachemire uses the request time instead because Pi does not save the response start. The
[Anthropic TTL audit](../../docs/cache-anthropic-ttl-audit-2026-09-26.md) found that
Anthropic entries still serve reads for 10s after their TTL, so the clock includes that
grace.

The `~` re-write count starts from the prior billed prompt-side usage. It is not the
whole next prompt, which adds your new message and other suffix content. After a model
switch, Cachemire estimates canonical history in the new model's tokenizer and keeps
that estimate through send. It does not substitute the previous model's billed count,
which may use different tokenization or describe an earlier prompt. A new message,
images or gateway rewrite can make the eventual provider count differ.

<!-- BEGIN GENERATED CACHE RETENTION: clock-examples -->
```text
◍ cache expires in 30s · next send may re-write ~109.8k (~$1.37)
◍ cache state unknown · 30m retention minimum reached · next send may re-send ~109.8k uncached (~$1.37)
◍ cache stale · 24h retention maximum reached · next send may re-send ~109.8k uncached (~$1.37)
◍ cache stale · TTL expired · next send may re-write ~109.8k (~$1.37)
◍ cache stale after compaction · next send may re-write changed history
```
<!-- END GENERATED CACHE RETENTION: clock-examples -->

## Find out why the cache broke

Cachemire fingerprints every request, including the system prompt, each tool and
each history message. If a call's `cacheRead` collapses, the break notice names a cause
only when payload or retention evidence supports it. Otherwise it reports the cause as
unknown. Provider usage does not reveal eviction, routing, replica or cache entry
identity.

The notice appears at send time, where Cachemire can tie it to the request. It
updates in place when usage arrives. Progressive wording and `~` show an in-flight
expectation. Past-tense wording shows exact actuals.

Healthy caches stay quiet. Notices appear only above a materiality threshold. The
default threshold is $0.05 or 20k re-written tokens.

A call is a hit when it reads at least 80% of what the last call cached and what it did
not read is under that threshold. The share alone is not enough: a 300k prompt can read
83% of its cache and still re-write 50k tokens. That call is reported as partial, with
the tokens lost. `missWarnUsd` and `missWarnTokens` set the threshold.

The turn line's `% cached` is the share of the whole prompt read from cache. Tokens
written to the cache count as prompt tokens that were not read from it, so a turn that
re-wrote its history does not read as fully cached.

Claude Code subscription models get named causes when the provider hands Pi its request.
The [pi-claude-code fork](https://github.com/tmustier/pi-claude-code) that Vibes installs
does; upstream pi-claude-code sends the request from the Claude Code CLI without showing
it to Pi, and a break there is reported with cause unknown.

When the cause is unknown but the provider still promised the entry, the notice says how
far into that promise the call was, for example `8s into a 5m TTL`: the request changed
in a way no hook showed, or the provider dropped the entry early.

### Side requests

Extensions call the model beside the agent loop: to name the session, to answer a message
typed mid-run, to run a background check. Pi's request hooks never see these calls, but
each is saved in the session as a usage entry naming its kind, model and billed tokens,
and Cachemire reads them there. It needs nothing from the extension that made the call.

A side request sent on the agent's model while the agent's prompt is cached could have
read that prefix: copying the agent's request and adding a question after it costs a
cache read. One that pays full price for the same tokens instead is reported by name:

```
◍ side cache partial · you_should_know_check · read 27.2k of 57.1k the agent cached 4s earlier · sent 44.1k uncached · $0.18
```

The expectation is the smaller of the agent's cached prompt and the side request's own
prompt, so a small unrelated call, such as a 1k composer prediction, stays quiet. A side
request on another model, after a compaction, or after the agent's cache window has
passed, is not judged. The same materiality threshold applies, and from the second loss
the line carries the session's count and cost so far. `/cache` lists every side request
by kind and model, with what each read, what it sent uncached, and what it lost.

Cachemire reads a side request when the next event arrives: a model reply, a run
settling, or the session being renamed. One that ends while Pi is idle is reported then.
Nothing is saved for these notices: they are worked out from the session's own entries,
so a resumed session shows the same ledger and announces nothing twice.

Changing thinking effort on direct Anthropic Claude Fable 5.1 also stays quiet because
the model preserves the cached prefix. GPT-6 Astra needs an append-only
`configuration_update` for the same result; Pi 0.85.1 changes request-level effort, so
Cachemire expects that payload change to break the cache until the bill says otherwise.

The bill outranks the payload. A later-loaded extension can rewrite the request after
Cachemire has read it, so the billed effort changes on a route decide what Cachemire
expects from that route for the rest of the process. A hit on an effort the route has
never billed before says so once and silences later warnings on that route; a miss that
the payload attributed to thinking, while the window still promised a warm entry,
reinstates them. Returning to an effort billed earlier proves nothing either way,
because providers keep a warm entry per effort, and a miss after the window stopped
vouching proves nothing either, because eviction explains it just as well. The path
Cachemire is on decides what a change is measured from, at start and on every branch
switch:

```
◍ cache held · read 29.8k of 30.0k expected · effort low → high kept the prefix warm on this route
```

```
◍ cache breaking · re-writing ~138.2k (~$2.59) · cause: 5m TTL reached after 9h50m idle   (in flight)
◍ cache after compaction · reused 34.9k of the last pre-compaction 72.5k prompt (48%) · processed 39.1k uncached
◍ cache broke · re-wrote 138.2k of 139.6k prompt (99%) · $0.52 · cause: 5m TTL reached after 9h50m idle
◍ cache partial · read 41.2k of 138.2k expected · re-wrote 138.2k (76% of prompt) · cause: system prompt changed
◍ cache held · read 76.0k of 77.7k expected · prefix stayed warm              (prediction wrong, good news)
```

Tree navigation follows the selected branch's cache lineage. Cachemire anchors each
live billed request to its session path, then chooses the last provider-billed prompt on
the active path instead of pricing the abandoned leaf. Only descendants with a
compatible provider, model, cache window and payload fingerprint can refresh that
baseline. Continuing
with a divergent suffix is ordinary prefix growth, so it needs no warning suppression;
the next response supplies the exact cached and uncached split.

A compaction prediction stays unsized because the new prefix is not provider-known
until the next response. The resolved line uses exact provider usage. `Reused` means
the first normal agent call after compaction read an unchanged prefix from the last
normal pre-compaction prompt. The separate summarizer request does not reuse that
prefix, and this is not a count of semantic conversation tokens retained by the
compactor. The percentage therefore uses the last pre-compaction prompt as its
denominator. The processed count is ordinary input plus explicit cache-write input:
everything in the new prompt that was not a cache read. It carries no percentage. If the
model also changed, Cachemire withholds the prior count and share rather than
compare values from different tokenizers.

## See the cost of each turn

Cachemire prints a turn ledger line after every user turn. Run `/cache` to see the
full per-call table.

The example below is a live capture. It shows a cold start, 2 hits and then an observed
miss. The notice names a thinking-level change only when the request fingerprint supports
that cause.

```
◍ turn: 7 calls · 2m41s · read 940.1k (98.5% cached) · wrote 11.2k · out 4.2k · $0.09
```

![Cachemire /cache ledger table](../../docs/img/pi-cachemire-ledger.png)

The savings line compares actual spend with the cost if every token had been billed
at base input rates. Use it to answer the question: "Is caching working?"

## Install

Install from npm:

```bash
pi install npm:pine-of-glass
```

Try it for one run without installing:

```bash
pi -e npm:pine-of-glass
```

For local development from a clone:

```bash
pi -e ./extensions/pi-cachemire
```

## Use Cachemire

You do not need to press anything. Warnings appear above the editor when the cache needs
attention, notices appear automatically and the turn line follows each turn. Run `/cache`
to print the per-call ledger table.

Config lives at `~/.pi/agent/pi-cachemire.json` or `<project>/.pi/pi-cachemire.json`.
Set `turnSummaryMinCalls` higher if you only want a ledger line for multi-call turns.
Set `"debug": true` in the user-level file to keep warning markers enabled on every
Pi launch.

```json
{
  "debug": false,
  "widget": true,
  "turnSummary": true,
  "turnSummaryMinCalls": 1,
  "missWarnings": true,
  "missWarnUsd": 0.05,
  "missWarnTokens": 20000
}
```

## Understand reporting and data handling

Cachemire follows these rules:

- Token and cost numbers come from provider-reported usage in assistant messages.
  Pi 0.85.1 normalizes Moonshot and Together cache-read counts natively.
- The model-switch forecast is the only estimate and is always labelled `est`.
  Forensic causes come from observed payload diffs. Cachemire does not infer them.
- Cachemire's UI lines do not enter LLM context. With `"debug": true`, each
  displayed in-flight break warning writes a non-context `cachemire-warning`
  entry (cause kind only). Compare it with the first assistant response on that
  branch, skipping cache-warming usage. No response or zero usage means the outcome
  is unknown, not a match to a later turn. Otherwise no markers are saved.
- Freshness wording follows the generated policy table above. Unknown retention stays
  silent. Under subscription auth, Cachemire marks savings as notional.
- Hot reloads reattach process-live payload fingerprints to the same persisted calls,
  so tool-schema and other prefix changes remain diagnosable. Sessions restored with
  `--continue` rebuild the active ledger and all-branch cache baselines from session
  usage. Cachemire marks restored rows and excludes them from savings because their
  pricing context is unknown. Model-level policies resolve through the same registry;
  request-only payload evidence does not survive a process restart or session resume.

## Understand the model behind the wording

Cachemire uses 4 rules:

- **Evidence** distinguishes a TTL, a minimum, a maximum, a bounded window and unknown
  retention.
- **Scope** ties a cache entry to the provider, model, wire API and byte-exact prefix.
  Switch-back warmth needs exact identity and an active TTL or minimum, including the
  minimum phase of a bounded window. Unknown retention waits for billed usage.
- **Retention** follows the generated policy table. It makes no elapsed-time claim for
  unknown routes.
- **Currency** keeps exact tokens and cost in the tokenizer and price card that billed
  them. Cross-model sizes are labelled estimates in the target currency. A prior billed
  prompt count is a baseline, not the whole next prompt.

Read the [retention audit](../../docs/cache-retention-audit-2026-08-04.md) for policy
evidence, the [thinking-change audit](../../docs/cache-thinking-change-audit-2026-09-10.md)
for the Fable and Astra probes, and
[`docs/pi-cachemire.md`](../../docs/pi-cachemire.md) for lifecycle semantics.

## Compare Cachemire with the other extensions

| | granularity | currency | question |
|---|---|---|---|
| contextimate | static prefix | estimated tokens | what am I carrying? |
| traceline | per tool call | exact chars | what did tools do? |
| **cachemire** | per model call / turn | exact provider tokens & $ (est across a model switch) | what did the loop cost, and why? |

The ledger starts with the family panel header (`[Cachemire]` in the theme accent).
Notices, ledgers and clocks follow Pi's selected theme, including `system`. Existing
lines recolour on a theme change while their historical facts stay fixed. See the
[dark and light captures](../../README.md#themes). The `◍` / `○ ● ◑ ◌` glyphs
come from the family vocabulary. Read
[`docs/design-language.md`](../../docs/design-language.md) for details.

## Keep scrollback lines across chat rebuilds

Cachemire appends scrollback lines directly to pi's chat container, which it finds
structurally like Traceline. The lines persist across pi's chat rebuilds.

Each line has a durable anchor. Cachemire re-attaches it after compaction, tree
navigation, reload or settings changes rebuild the chat. If the anchor disappears,
Cachemire drops the line. Ctrl+T updates existing components in both regular and
fullscreen modes, so it preserves the lines without re-attachment.

When the chat container is unavailable, Cachemire uses plain `notify` lines. The
contract suite checks the container interface. Cachemire does not modify Pi's
`node_modules`; see the [compatibility notes](../../README.md#compatibility).
