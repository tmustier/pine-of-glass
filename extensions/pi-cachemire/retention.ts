import { isJsonObject } from "../_lib/boundary.ts";
import { formatDuration } from "../_lib/fmt.ts";
import { TTL_LONG_MS, TTL_SHORT_MS } from "./classify.ts";
import { claudeCodeTtlMs, type PromptCacheTiers } from "./prompt-cache.ts";
import { OPENAI_MINIMUM_MINOR, type RetentionEvidenceSourceId } from "./retention-sources.ts";
export { RETENTION_EVIDENCE_SOURCES } from "./retention-sources.ts";
export { promptCacheLookup } from "./prompt-cache.ts";
import type { CacheWindow, UsageLike } from "./types.ts";

export function inferAnthropicTtlMs(
  env: Record<string, string | undefined> = process.env,
): number {
  return env.PI_CACHE_RETENTION === "long" ? TTL_LONG_MS : TTL_SHORT_MS;
}

// Direct Anthropic served 5-minute and 1-hour entries for 10s past the documented TTL,
// timed from the response start of the call that last read or wrote them
// (docs/cache-anthropic-ttl-audit-2026-09-26.md).
const ANTHROPIC_GRACE_MS = 10_000;

function anthropicContract(ttlMs: number, source: "observed" | "inferred"): KnownCacheWindow {
  return { kind: "contract", ttlMs, source, graceMs: ANTHROPIC_GRACE_MS };
}

const OPENAI_EXTENDED_VALUE = "24h";

type KnownCacheWindow = Exclude<CacheWindow, { kind: "unknown" }>;
type Activation = "read" | "read-or-write";

export interface RetentionMatch {
  window: KnownCacheWindow;
  activation: Activation;
}

export const OPENAI_MINIMUM_WINDOW = {
  kind: "minimum",
  minMs: 30 * 60 * 1000,
} as const satisfies CacheWindow;

export const OPENAI_EXTENDED_WINDOW = {
  kind: "maximum",
  maxMs: 24 * TTL_LONG_MS,
} as const satisfies CacheWindow;

const GROQ_WINDOW = {
  kind: "contract",
  ttlMs: 2 * TTL_LONG_MS,
  source: "observed",
} as const satisfies CacheWindow;

export const CEREBRAS_BOUNDED_WINDOW = {
  kind: "bounded",
  minMs: TTL_SHORT_MS,
  maxMs: TTL_LONG_MS,
} as const satisfies CacheWindow;

const MINIMAX_MODELS = new Set(["MiniMax-M2.7", "MiniMax-M2.7-highspeed"]);
const GROQ_MODELS = new Set([
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-safeguard-20b",
]);
const BEDROCK_CACHE_MODELS = new Set([
  "anthropic.claude-haiku-4-5-20251001-v1:0",
  "anthropic.claude-opus-4-5-20251101-v1:0",
  "anthropic.claude-opus-4-6-v1",
  "anthropic.claude-sonnet-4-5-20250929-v1:0",
  "anthropic.claude-sonnet-4-6",
]);
const BEDROCK_LONG_MODELS = new Set([
  "anthropic.claude-haiku-4-5-20251001-v1:0",
  "anthropic.claude-opus-4-5-20251101-v1:0",
  "anthropic.claude-sonnet-4-5-20250929-v1:0",
]);



interface RetentionIdentity {
  provider?: string;
  model?: string;
  api?: string;
}

interface ModelRetentionEvidence extends RetentionIdentity {
  env: Record<string, string | undefined>;
  promptCache?: PromptCacheTiers;
}

interface RequestRetentionEvidence extends RetentionIdentity {
  ttlMs?: number;
  payload: unknown;
}

interface RetentionPolicy {
  route: string;
  evidence: string;
  behavior: string;
  sourceIds: readonly [RetentionEvidenceSourceId, ...RetentionEvidenceSourceId[]];
  activation: Activation;
  resolveModel?: (input: ModelRetentionEvidence) => KnownCacheWindow | undefined;
  resolveRequest?: (input: RequestRetentionEvidence) => KnownCacheWindow | undefined;
}

function onRoute(input: RetentionIdentity, provider: string, api: string): boolean {
  return input.provider === provider && input.api === api;
}

function terminalModelId(model: string | undefined): string {
  return (model ?? "").toLowerCase().split("/").at(-1) ?? "";
}

function gpt5Minor(model: string | undefined): number | undefined {
  const id = terminalModelId(model);
  if (id === "gpt-5") return 0;
  const version = /^gpt-5\.(\d+)(?:-|$)/.exec(id);
  return version === null ? undefined : Number(version[1]);
}

function usesMinimumRetention(input: RetentionIdentity): boolean {
  const minor = gpt5Minor(input.model);
  const supportedModel = (minor !== undefined && minor >= OPENAI_MINIMUM_MINOR) ||
    /^gpt-6(?:-(?:astra|luna|sol))?$/.test(terminalModelId(input.model));
  const route = onRoute(input, "openai", "openai-responses") ||
    onRoute(input, "openai-codex", "openai-codex-responses");
  return route && supportedModel;
}

function groqWindow(input: RetentionIdentity): KnownCacheWindow | undefined {
  return onRoute(input, "groq", "openai-completions") && input.model !== undefined && GROQ_MODELS.has(input.model)
    ? GROQ_WINDOW
    : undefined;
}

function cerebrasWindow(input: RetentionIdentity): KnownCacheWindow | undefined {
  return onRoute(input, "cerebras", "openai-completions") && input.model !== undefined
    ? CEREBRAS_BOUNDED_WINDOW
    : undefined;
}

export const RETENTION_POLICIES: readonly RetentionPolicy[] = [
  {
    route: "Direct Anthropic",
    evidence: "live `cache_control`, or Pi's restored-session retention default",
    behavior: "activate the observed or inferred TTL after a cache read or write; " +
      `the entry expires ${formatDuration(ANTHROPIC_GRACE_MS)} after its TTL`,
    sourceIds: ["anthropic-docs", "anthropic-ttl-probe", "installed-pi"],
    activation: "read-or-write",
    resolveModel: (input) => onRoute(input, "anthropic", "anthropic-messages")
      ? anthropicContract(inferAnthropicTtlMs(input.env), "inferred")
      : undefined,
    resolveRequest: (input) => onRoute(input, "anthropic", "anthropic-messages") &&
      (input.ttlMs === TTL_SHORT_MS || input.ttlMs === TTL_LONG_MS)
      ? anthropicContract(input.ttlMs, "observed")
      : undefined,
  },
  { route: "Claude Code subscription (pi-claude-code)",
    evidence: "live `cache_control` when the provider hands Pi its request; else the model's `promptCache` " +
      "lifetime for Pi's retention tier, else the route",
    behavior: "after a cache read or write, activate the observed TTL, or the declared 5-minute or 1-hour TTL " +
      `(1 hour when undeclared, unknown for any other lifetime), plus ${formatDuration(ANTHROPIC_GRACE_MS)} grace`,
    sourceIds: ["pi-claude-code", "pi-claude-code-fork", "pi-claude-code-fork-request", "anthropic-ttl-probe"], activation: "read-or-write",
    resolveModel: (input) => {
      const ttlMs = onRoute(input, "claude-code", "claude-code-stream-json") ? claudeCodeTtlMs(input.promptCache, input.env) : undefined;
      return ttlMs === undefined ? undefined : anthropicContract(ttlMs, "inferred");
    },
    // A request that reached Pi carries its own lifetime. Without markers Claude Code wrote no entry.
    resolveRequest: (input) => onRoute(input, "claude-code", "claude-code-stream-json") &&
      (input.ttlMs === TTL_SHORT_MS || input.ttlMs === TTL_LONG_MS)
      ? anthropicContract(input.ttlMs, "observed")
      : undefined },
  {
    route: `OpenAI or OpenAI Codex, GPT-5.${OPENAI_MINIMUM_MINOR}+ or GPT-6`,
    evidence: "documented `prompt_cache_options.ttl` default",
    behavior: `after a cache read or write, use the ${formatDuration(OPENAI_MINIMUM_WINDOW.minMs)} minimum; ` +
      "then show that the cache state is unknown",
    sourceIds: ["openai-docs", "installed-pi"],
    activation: "read-or-write",
    resolveModel: (input) => usesMinimumRetention(input) ? OPENAI_MINIMUM_WINDOW : undefined,
    resolveRequest: (input) => usesMinimumRetention(input) ? OPENAI_MINIMUM_WINDOW : undefined,
  },
  {
    route: `Direct official OpenAI API, GPT-5 below GPT-5.${OPENAI_MINIMUM_MINOR}`,
    evidence: `outgoing payload contains \`prompt_cache_retention: "${OPENAI_EXTENDED_VALUE}"\``,
    behavior: `after a cache read, record a ${formatDuration(OPENAI_EXTENDED_WINDOW.maxMs)} maximum ` +
      "with no warmth claim before it",
    sourceIds: ["openai-docs", "installed-pi"],
    activation: "read",
    resolveRequest: (input) => {
      if (!onRoute(input, "openai", "openai-responses") || !isJsonObject(input.payload)) return undefined;
      const minor = gpt5Minor(input.model);
      return minor !== undefined && minor < OPENAI_MINIMUM_MINOR &&
        input.payload.prompt_cache_retention === OPENAI_EXTENDED_VALUE
        ? OPENAI_EXTENDED_WINDOW
        : undefined;
    },
  },
  {
    route: "MiniMax M2.7, global and China routes",
    evidence: "outgoing 5-minute `cache_control` on an M2.7 model",
    behavior: "activate the 5-minute TTL after a cache read or write",
    sourceIds: ["minimax-docs", "installed-pi"],
    activation: "read-or-write",
    resolveModel: (input) => (input.provider === "minimax" || input.provider === "minimax-cn") &&
      input.api === "anthropic-messages" && input.model !== undefined && MINIMAX_MODELS.has(input.model)
      ? { kind: "contract", ttlMs: TTL_SHORT_MS, source: "inferred" }
      : undefined,
    resolveRequest: (input) => (input.provider === "minimax" || input.provider === "minimax-cn") &&
      input.api === "anthropic-messages" && input.model !== undefined && MINIMAX_MODELS.has(input.model) &&
      input.ttlMs === TTL_SHORT_MS
      ? { kind: "contract", ttlMs: TTL_SHORT_MS, source: "observed" }
      : undefined,
  },
  {
    route: "Amazon Bedrock, documented Claude 4.5 and 4.6 models",
    evidence: "outgoing `cachePoint` with a model-supported TTL",
    behavior: "activate the 5-minute or 1-hour TTL after a cache read or write",
    sourceIds: ["bedrock-docs", "installed-pi"],
    activation: "read-or-write",
    resolveRequest: (input) => {
      if (!onRoute(input, "amazon-bedrock", "bedrock-converse-stream")) return undefined;
      if (!isJsonObject(input.payload)) return undefined;
      const blocks: unknown[] = Array.isArray(input.payload.system) ? [...input.payload.system] : [];
      if (Array.isArray(input.payload.messages)) {
        for (const message of input.payload.messages) {
          if (isJsonObject(message) && Array.isArray(message.content)) blocks.push(...message.content);
        }
      }

      let ttlMs: number | undefined;
      for (const block of blocks) {
        if (!isJsonObject(block) || !isJsonObject(block.cachePoint) || block.cachePoint.type !== "default") continue;
        const found = block.cachePoint.ttl === "1h"
          ? TTL_LONG_MS
          : block.cachePoint.ttl === undefined || block.cachePoint.ttl === "5m" ? TTL_SHORT_MS : undefined;
        if (found === undefined || (ttlMs !== undefined && ttlMs !== found)) return undefined;
        ttlMs = found;
      }
      const model = (input.model ?? "").replace(/^(?:au|eu|global|jp|us)\./, "");
      if (ttlMs === undefined || !BEDROCK_CACHE_MODELS.has(model) ||
          (ttlMs === TTL_LONG_MS && !BEDROCK_LONG_MODELS.has(model))) return undefined;
      return { kind: "contract", ttlMs, source: "observed" };
    },
  },
  {
    route: "Groq GPT-OSS models",
    evidence: "automatic cache read on a documented GPT-OSS model",
    behavior: "start or refresh the 2-hour inactivity TTL after a cache read",
    sourceIds: ["groq-docs", "installed-pi"],
    activation: "read",
    resolveModel: groqWindow,
    resolveRequest: groqWindow,
  },
  {
    route: "Direct Cerebras, all models",
    evidence: "automatic caching with a guaranteed 5-minute TTL and a 1-hour maximum",
    behavior: "after a cache read, claim warmth before 5 minutes, unknown state until 1 hour, then stale",
    sourceIds: ["cerebras-docs", "installed-pi"],
    activation: "read",
    resolveModel: cerebrasWindow,
    resolveRequest: cerebrasWindow,
  },
];

export function retentionForModel(
  provider: string | undefined,
  model: string | undefined,
  api: string | undefined,
  context: Partial<Omit<ModelRetentionEvidence, keyof RetentionIdentity>> = {},
): RetentionMatch | undefined {
  const input = { provider, model, api, env: context.env ?? process.env, promptCache: context.promptCache };
  for (const policy of RETENTION_POLICIES) {
    const window = policy.resolveModel?.(input);
    if (window !== undefined) return { window, activation: policy.activation };
  }
  return undefined;
}

export function retentionForRequest(input: RequestRetentionEvidence): RetentionMatch | undefined {
  for (const policy of RETENTION_POLICIES) {
    const window = policy.resolveRequest?.(input);
    if (window !== undefined) return { window, activation: policy.activation };
  }
  return undefined;
}

export function confirmedWindow(
  retention: RetentionMatch | undefined,
  usage: Pick<UsageLike, "cacheRead" | "cacheWrite">,
): CacheWindow | undefined {
  if (retention === undefined) return undefined;
  if (usage.cacheRead > 0) return retention.window;
  return retention.activation === "read-or-write" && usage.cacheWrite > 0 ? retention.window : undefined;
}

export function windowLabel(window: CacheWindow): string {
  switch (window.kind) {
    case "contract":
      return `${formatDuration(window.ttlMs)} TTL${window.source === "inferred" ? " (inferred)" : ""}`;
    case "minimum":
      return `${formatDuration(window.minMs)} minimum`;
    case "maximum":
      return `${formatDuration(window.maxMs)} maximum`;
    case "bounded":
      return `${formatDuration(window.minMs)} minimum to ${formatDuration(window.maxMs)} maximum`;
    default:
      return "retention unknown";
  }
}
