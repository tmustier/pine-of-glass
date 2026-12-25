# Cache retention audit, 4 August 2026

Corrected on 5 August 2026 after rechecking the GPT-5.6 model-family default.

Updated on 8 September 2026 after Cerebras documented automatic caching for all
models, a guaranteed 5-minute TTL and a 1-hour maximum. Cachemire now treats that as a
bounded window: warm before 5 minutes, unknown from 5 minutes to 1 hour, and stale only
at the maximum.

Updated on 23 September 2026 to include GPT-6 Sol and Luna alongside Astra on the
exact direct OpenAI and Codex routes. OpenAI's GPT-5.6-and-later 30-minute minimum
applies to these models; it is not a guaranteed expiry.

Updated on 26 September 2026 after live probes showed direct Anthropic 5-minute and
1-hour entries serving reads until 10s past their TTL, timed from the response start.
Cachemire adds that grace to both contracts and anchors live clocks at the response
start. The
[Anthropic TTL audit](./cache-anthropic-ttl-audit-2026-09-26.md) records the method and
limits.

## Outcome

The generated evidence matrix and runtime resolution use the same typed registry.

## Evidence reviewed

<!-- BEGIN GENERATED CACHE RETENTION: evidence-sources -->
- [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching), reviewed 23 September 2026: GPT-5.6+ and GPT-6 minimum eligibility, plus legacy extended retention
- [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), reviewed 4 August 2026: ephemeral cache TTL contracts
- [Cachemire Anthropic TTL boundary probe](https://github.com/tmustier/pine-of-glass/blob/main/docs/cache-anthropic-ttl-audit-2026-09-26.md), reviewed 26 September 2026: live 5-minute and 1-hour entries serve reads until 10s past the TTL, timed from the response start
- [MiniMax Anthropic-compatible caching](https://platform.minimax.io/docs/api-reference/anthropic-api-compatible-cache.md), reviewed 5 August 2026: M2.7 explicit 5-minute cache entries
- [Amazon Bedrock prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html), reviewed 5 August 2026: Claude cache points, model support and TTLs
- [Groq prompt caching](https://console.groq.com/docs/prompt-caching), reviewed 5 August 2026: GPT-OSS cache support and 2-hour inactivity expiry
- [Cerebras prompt caching](https://inference-docs.cerebras.ai/capabilities/prompt-caching), reviewed 8 September 2026: all-model automatic caching, guaranteed 5-minute TTL and 1-hour maximum
- [pi-claude-code request rewriting](https://github.com/earendil-works/pi-claude-code/blob/d5b5e04/src/claude-cli.ts), reviewed 21 December 2026: Claude Code requests carry 1-hour `cache_control` breakpoints
- [pi-claude-code fork model catalogue](https://github.com/tmustier/pi-claude-code/blob/89cd61f/src/model-catalog.ts), reviewed 21 December 2026: models declare `promptCache` lifetimes of 3600s for both retention tiers
- [pi-claude-code fork request hook](https://github.com/tmustier/pi-claude-code/blob/354fcd1/src/claude-cli.ts), reviewed 25 December 2026: the fork hands Pi the request it sends to Anthropic, `cache_control` lifetimes included
- Installed Pi request builders and model records, reviewed 8 September 2026: Pi 0.85.1 provider payloads, native normalized usage and generated model catalogue
<!-- END GENERATED CACHE RETENTION: evidence-sources -->

OpenAI states that `prompt_cache_options.ttl` applies to GPT-5.6 and later models,
including GPT-6 Astra, Luna and Sol. Its only supported value is `30m`, which is also
the default. A
cached prefix remains eligible for reuse for at least 30 minutes. OpenAI may retain it
longer. The model default also applies when the client omits the field, including Pi's
Codex request shape.

## Supported evidence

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

`in_memory` is not a supported Cachemire retention signal. Cachemire also has no
5-minute to 1-hour OpenAI band.

A minimum does not provide a maximum. Reaching 30 minutes does not prove eviction or
explain a miss. Cachemire changes the clock to `cache state unknown` at that boundary.
Likewise, Cerebras's 5-minute guarantee does not imply eviction then, and its 1-hour
maximum does not prove warmth before then.

## Limits of provider usage

Provider usage proves how many tokens were read and written. It does not expose:

- eviction cause
- routing or replica identity
- cache entry identity

A 512-token alignment is not evidence of any of those facts. An unexplained miss must
remain unexplained.

The prior billed prompt-side token count is also not the whole next prompt. The next
request adds the new user message and other suffix content. Cachemire may use the prior
count as a labelled comparison baseline, but not as an exact next-request size.
