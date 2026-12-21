import assert from "node:assert/strict";
import test from "node:test";
import { TTL_LONG_MS, TTL_SHORT_MS } from "../../extensions/pi-cachemire/classify.ts";
import {
  CEREBRAS_BOUNDED_WINDOW,
  confirmedWindow,
  OPENAI_EXTENDED_WINDOW,
  OPENAI_MINIMUM_WINDOW,
  retentionForModel,
  retentionForRequest,
} from "../../extensions/pi-cachemire/retention.ts";
import { parsePromptCache } from "../../extensions/pi-cachemire/prompt-cache.ts";

const CACHE_WRITE = { cacheRead: 0, cacheWrite: 1_024 };
const CACHE_READ = { cacheRead: 1_024, cacheWrite: 0 };

test("Claude Code retention follows the model's declared prompt cache lifetime", () => {
  const claudeCode = (context: { env: Record<string, string>; promptCache?: unknown }) =>
    retentionForModel("claude-code", "claude-opus-5-5", "claude-code-stream-json",
      { env: context.env, promptCache: parsePromptCache(context.promptCache) })?.window;
  const contract = (ttlMs: number) => ({ kind: "contract", ttlMs, source: "inferred", graceMs: 10_000 });

  // Upstream declares nothing; its requests carry 1-hour breakpoints.
  assert.deepEqual(claudeCode({ env: {} }), contract(TTL_LONG_MS));
  // The fork declares 1 hour for both tiers.
  const fork = { short: 3600, long: 3600 };
  assert.deepEqual(claudeCode({ env: {}, promptCache: fork }), contract(TTL_LONG_MS));
  // A models.json override can declare 5 minutes for the short tier only.
  const shortened = { short: 300, long: 3600 };
  assert.deepEqual(claudeCode({ env: {}, promptCache: shortened }), contract(TTL_SHORT_MS));
  assert.deepEqual(claudeCode({ env: { PI_CACHE_RETENTION: "long" }, promptCache: shortened }), contract(TTL_LONG_MS));
  // A tier left undeclared keeps the route default.
  assert.deepEqual(claudeCode({ env: {}, promptCache: { long: 300 } }), contract(TTL_LONG_MS));
  // Anthropic offers no other lifetime, so anything else stays unknown.
  assert.equal(claudeCode({ env: {}, promptCache: { short: 1800 } }), undefined);
  assert.equal(claudeCode({ env: {}, promptCache: { short: "1h" } }), undefined);
  // The declaration only speaks for the Claude Code route.
  assert.equal(retentionForModel("claude-code", "claude-opus-5-5", "anthropic-messages", { promptCache: parsePromptCache(fork) }), undefined);
});

test("model retention is limited to documented provider, API and model routes", () => {
  assert.deepEqual(
    retentionForModel("anthropic", "claude-sonnet-4-6", "anthropic-messages", { env: {} })?.window,
    { kind: "contract", ttlMs: TTL_SHORT_MS, source: "inferred", graceMs: 10_000 },
  );
  assert.deepEqual(
    retentionForModel("anthropic", "claude-sonnet-4-6", "anthropic-messages", { env: { PI_CACHE_RETENTION: "long" } })?.window,
    { kind: "contract", ttlMs: TTL_LONG_MS, source: "inferred", graceMs: 10_000 },
  );
  assert.equal(
    retentionForModel("openai-codex", "gpt-5.6-sol", "openai-codex-responses")?.window,
    OPENAI_MINIMUM_WINDOW,
  );
  assert.equal(
    retentionForModel("openai", "gpt-5.6", "openai-responses")?.window,
    OPENAI_MINIMUM_WINDOW,
  );
  for (const [provider, api] of [
    ["openai", "openai-responses"],
    ["openai-codex", "openai-codex-responses"],
  ] as const) {
    for (const model of ["gpt-6", "gpt-6-astra", "gpt-6-luna", "gpt-6-sol"]) {
      assert.equal(retentionForModel(provider, model, api)?.window, OPENAI_MINIMUM_WINDOW);
    }
    assert.equal(retentionForModel(provider, "gpt-6-unknown", api), undefined);
  }
  assert.equal(retentionForModel("openai", "gpt-5.5", "openai-responses"), undefined);
  assert.equal(retentionForModel("openai", "gpt-6-astra", "openai-completions"), undefined);
  assert.equal(retentionForModel("openrouter", "gpt-6-astra", "openai-completions"), undefined);
  assert.deepEqual(
    retentionForModel("minimax-cn", "MiniMax-M2.7-highspeed", "anthropic-messages")?.window,
    { kind: "contract", ttlMs: TTL_SHORT_MS, source: "inferred" },
  );
  assert.equal(
    retentionForModel(
      "amazon-bedrock",
      "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
      "bedrock-converse-stream",
    ),
    undefined,
  );
  assert.deepEqual(
    retentionForModel("groq", "openai/gpt-oss-120b", "openai-completions")?.window,
    { kind: "contract", ttlMs: 2 * TTL_LONG_MS, source: "observed" },
  );
  assert.equal(retentionForModel("groq", "qwen/qwen3-32b", "openai-completions"), undefined);
  assert.equal(
    retentionForModel("cerebras", "gpt-oss-120b", "openai-completions")?.window,
    CEREBRAS_BOUNDED_WINDOW,
  );
  assert.equal(
    retentionForModel("cerebras", "qwen-3.8-27b", "openai-completions")?.window,
    CEREBRAS_BOUNDED_WINDOW,
  );
  assert.equal(retentionForModel("cerebras", undefined, "openai-completions"), undefined);
  assert.equal(retentionForModel("cerebras", "qwen-3.8-27b", "openai-responses"), undefined);
});

test("live request evidence resolves the supported retention contracts", () => {
  assert.equal(
    retentionForRequest({
      provider: "openai",
      model: "gpt-5.6",
      api: "openai-responses",
      payload: {},
    })?.window,
    OPENAI_MINIMUM_WINDOW,
  );
  for (const model of ["gpt-6-astra", "gpt-6-luna", "gpt-6-sol"]) {
    assert.equal(
      retentionForRequest({
        provider: "openai-codex",
        model,
        api: "openai-codex-responses",
        payload: {},
      })?.window,
      OPENAI_MINIMUM_WINDOW,
    );
  }
  assert.equal(
    retentionForRequest({
      provider: "openai-codex",
      model: "gpt-5.5-codex",
      api: "openai-codex-responses",
      payload: { prompt_cache_retention: "24h" },
    }),
    undefined,
  );
  assert.deepEqual(
    retentionForRequest({
      provider: "minimax",
      model: "MiniMax-M2.7",
      api: "anthropic-messages",
      ttlMs: TTL_SHORT_MS,
      payload: {},
    })?.window,
    { kind: "contract", ttlMs: TTL_SHORT_MS, source: "observed" },
  );
  assert.deepEqual(
    retentionForRequest({
      provider: "amazon-bedrock",
      model: "us.anthropic.claude-opus-4-5-20251101-v1:0",
      api: "bedrock-converse-stream",
      payload: { system: [{ text: "prompt" }, { cachePoint: { type: "default", ttl: "1h" } }] },
    })?.window,
    { kind: "contract", ttlMs: TTL_LONG_MS, source: "observed" },
  );
  assert.equal(
    retentionForRequest({
      provider: "amazon-bedrock",
      model: "us.anthropic.claude-opus-4-6-v1",
      api: "bedrock-converse-stream",
      payload: { system: [{ cachePoint: { type: "default", ttl: "1h" } }] },
    }),
    undefined,
  );
  assert.equal(
    retentionForRequest({
      provider: "amazon-bedrock",
      model: "us.anthropic.claude-opus-4-5-20251101-v1:0",
      api: "bedrock-converse-stream",
      payload: {
        messages: [{
          role: "user",
          content: [{ toolUse: { name: "search", input: { cachePoint: { type: "default", ttl: "1h" } } } }],
        }],
      },
    }),
    undefined,
  );
  assert.deepEqual(
    retentionForRequest({
      provider: "cerebras",
      model: "qwen-3.8-27b",
      api: "openai-completions",
      payload: {},
    })?.window,
    CEREBRAS_BOUNDED_WINDOW,
  );
  assert.equal(
    retentionForRequest({
      provider: "openrouter",
      model: "openai/gpt-oss-120b",
      api: "openai-completions",
      payload: {},
    }),
    undefined,
  );
});

test("usage activates only the evidence each provider exposes", () => {
  const anthropic = retentionForRequest({
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    api: "anthropic-messages",
    ttlMs: TTL_SHORT_MS,
    payload: {},
  });
  const groq = retentionForRequest({
    provider: "groq",
    model: "openai/gpt-oss-120b",
    api: "openai-completions",
    payload: {},
  });
  const cerebras = retentionForRequest({
    provider: "cerebras",
    model: "qwen-3.8-27b",
    api: "openai-completions",
    payload: {},
  });
  const openaiExtended = retentionForRequest({
    provider: "openai",
    model: "gpt-5.5-codex",
    api: "openai-responses",
    payload: { prompt_cache_retention: "24h" },
  });
  assert.deepEqual(
    confirmedWindow(anthropic, CACHE_WRITE),
    { kind: "contract", ttlMs: TTL_SHORT_MS, source: "observed", graceMs: 10_000 },
  );
  assert.equal(confirmedWindow(groq, CACHE_WRITE), undefined);
  assert.equal(confirmedWindow(cerebras, CACHE_WRITE), undefined);
  assert.equal(confirmedWindow(cerebras, CACHE_READ), CEREBRAS_BOUNDED_WINDOW);
  assert.deepEqual(
    confirmedWindow(groq, CACHE_READ),
    { kind: "contract", ttlMs: 2 * TTL_LONG_MS, source: "observed" },
  );
  assert.equal(confirmedWindow(openaiExtended, CACHE_WRITE), undefined);
  assert.equal(confirmedWindow(openaiExtended, CACHE_READ), OPENAI_EXTENDED_WINDOW);
  assert.equal(confirmedWindow(anthropic, { cacheRead: 0, cacheWrite: 0 }), undefined);
});
