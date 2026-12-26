// Send-time forensics: payload fingerprinting, the first-divergence diff that names a
// break's cause, best-effort entry matching, and the resolved-call classification
// ladder. Everything here reasons from observed evidence (payloads, usage, windows);
// the wording rules live in the design language (§7) and render.ts speaks them.

import { createHash } from "node:crypto";
import { isJsonObject, stringValue } from "../_lib/boundary.ts";
import { formatDuration } from "../_lib/fmt.ts";
import type {
  CacheWindow,
  CallCause,
  CallClassification,
  Materiality,
  RequestFingerprint,
  UsageLike,
} from "./types.ts";
import { thinkingChangesPreserveCache, type ThinkingRoute } from "./thinking.ts";

// Anthropic's two contract retentions; the wire's cache_control ttl names which one.
export const TTL_SHORT_MS = 5 * 60 * 1000;
export const TTL_LONG_MS = 60 * 60 * 1000;

/** When a contract entry stops serving reads: its documented TTL plus any measured grace. */
export function contractExpiryMs(window: Extract<CacheWindow, { kind: "contract" }>): number {
  return window.ttlMs + (window.graceMs ?? 0);
}

export function pastWindow(window: CacheWindow | undefined, gapMs: number | undefined): boolean {
  if (!window || gapMs === undefined) return false;
  if (window.kind === "contract") return gapMs >= contractExpiryMs(window);
  if (window.kind === "maximum" || window.kind === "bounded") return gapMs >= window.maxMs;
  return false;
}

/** The window still promised a warm entry after this idle gap: a contract inside its
 * TTL, or a minimum (or bounded) retention inside its floor. A maximum promises nothing
 * before it, and an unknown window nothing at all. */
export function withinWarmPromise(window: CacheWindow | undefined, gapMs: number | undefined): boolean {
  if (!window || gapMs === undefined) return false;
  if (window.kind === "contract") return gapMs < contractExpiryMs(window);
  if (window.kind === "minimum" || window.kind === "bounded") return gapMs < window.minMs;
  return false;
}

// Shared cause wording for predictions and resolved classifications.
export function expiryCause(window: CacheWindow | undefined, gapMs: number | undefined): CallCause | undefined {
  if (!window || gapMs === undefined) return undefined;
  if (window.kind === "contract" && gapMs >= contractExpiryMs(window)) {
    return { kind: "ttl", detail: `${formatDuration(window.ttlMs)} TTL reached after ${formatDuration(gapMs)} idle` };
  }
  if ((window.kind === "maximum" || window.kind === "bounded") && gapMs >= window.maxMs) {
    return { kind: "ttl", detail: `${formatDuration(window.maxMs)} retention maximum reached after ${formatDuration(gapMs)} idle` };
  }
  return undefined;
}
const HIT_RATIO = 0.8;
export const MISS_RATIO = 0.2;

/**
 * Whether cached tokens that were not read back are worth a notice. A long prompt can read
 * 80% of its expectation and still re-write tens of thousands of tokens, so the share alone
 * cannot call that a hit. Priced at what the unread tokens cost over a read; pricing tiers
 * are ignored, which only understates a loss.
 */
export function materialLoss(lostTokens: number, material: Materiality | undefined): boolean {
  if (!material || lostTokens <= 0) return false;
  if (lostTokens >= material.tokens) return true;
  const { rates } = material;
  if (!rates) return false;
  const premium = (rates.cacheWrite || rates.input) - rates.cacheRead;
  return (lostTokens * premium) / 1_000_000 >= material.usd;
}

// --- fingerprinting --------------------------------------------------------------------

// Pi moves Anthropic and Bedrock breakpoints as the conversation grows. They are
// placement metadata, not prompt mutations.
function stripCacheMarkers(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((entry) => !isJsonObject(entry) || !isJsonObject(entry.cachePoint) ||
        entry.cachePoint.type !== "default" || Object.keys(entry).length !== 1)
      .map(stripCacheMarkers);
  }
  if (!isJsonObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key !== "cache_control") out[key] = stripCacheMarkers(entry);
  }
  return out;
}

function hashOf(value: unknown): string {
  return createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

export function fingerprintPayload(
  payload: unknown,
  route?: ThinkingRoute,
): RequestFingerprint {
  const body = isJsonObject(payload) ? payload : {};
  if (Array.isArray(body.input) || typeof body.instructions === "string") {
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const reasoning = isJsonObject(body.reasoning) ? body.reasoning : undefined;
    return {
      kind: "openai-responses",
      model: typeof body.model === "string" ? body.model : undefined,
      systemHash: body.instructions !== undefined ? hashOf(body.instructions) : undefined,
      toolHashes: tools.map((tool) => {
        const t = isJsonObject(tool) ? tool : {};
        const fn = isJsonObject(t.function) ? t.function : undefined;
        return { name: stringValue(t.name) ?? stringValue(fn?.name) ?? "?", hash: hashOf(tool) };
      }),
      messageHashes: (Array.isArray(body.input) ? body.input : []).map((item) => hashOf(item)),
      ttlMs: undefined,
      thinking: `effort ${stringValue(reasoning?.effort) ?? "default"}`,
    };
  }
  if (Array.isArray(body.messages)) {
    const messages = body.messages;
    // These backends cache only through explicit markers, so messages after the last
    // marked one were never cached. Other backends Pi sends markers to may cache past them.
    let cachedMessageCount: number | undefined;
    if (route?.provider === "anthropic" || route?.provider === "amazon-bedrock" || route?.provider === "claude-code" ||
      (route?.provider === "openrouter" && route.model.startsWith("anthropic/"))) {
      messages.forEach((message, index) => {
        const blocks = isJsonObject(message) && Array.isArray(message.content) ? message.content : [];
        if (blocks.some((block) => isJsonObject(block) && (block.cache_control !== undefined || block.cachePoint !== undefined))) {
          cachedMessageCount = index + 1;
        }
      });
    }
    const toolConfig = isJsonObject(body.toolConfig) ? body.toolConfig : undefined;
    const tools = Array.isArray(body.tools)
      ? body.tools
      : Array.isArray(toolConfig?.tools) ? toolConfig.tools : [];
    const additional = isJsonObject(body.additionalModelRequestFields)
      ? body.additionalModelRequestFields
      : undefined;
    // Pi sends budget, adaptive-effort, or disabled thinking on this wire.
    const thinkingValue = body.thinking ?? additional?.thinking;
    const thinking = isJsonObject(thinkingValue) ? thinkingValue : undefined;
    const outputValue = body.output_config ?? additional?.output_config;
    const output = isJsonObject(outputValue) ? outputValue : undefined;
    const effort = stringValue(output?.effort);
    const budget = thinking?.budget_tokens;
    const thinkingDescription = thinking?.type === "enabled"
      ? `thinking budget ${typeof budget === "number" ? budget : "?"}`
      : thinking?.type === "adaptive"
        ? effort ? `thinking effort ${effort}` : "thinking adaptive"
        : "thinking off";
    let ttlMs: number | undefined;
    const candidates: unknown[] = [];
    const system = body.system;
    if (Array.isArray(system)) candidates.push(...system);
    if (Array.isArray(body.tools)) candidates.push(...body.tools);
    for (const message of messages) {
      if (isJsonObject(message) && Array.isArray(message.content)) candidates.push(...message.content);
    }
    for (const block of candidates) {
      const control = isJsonObject(block) && isJsonObject(block.cache_control) ? block.cache_control : undefined;
      if (control?.type === "ephemeral") {
        ttlMs = control.ttl === "1h" ? TTL_LONG_MS : TTL_SHORT_MS;
        break;
      }
    }
    return {
      kind: "anthropic",
      model: typeof body.model === "string"
        ? body.model
        : typeof body.modelId === "string" ? body.modelId : undefined,
      systemHash: body.system !== undefined ? hashOf(stripCacheMarkers(body.system)) : undefined,
      toolHashes: tools.map((tool) => {
        const value = isJsonObject(tool) ? tool : {};
        const spec = isJsonObject(value.toolSpec) ? value.toolSpec : undefined;
        return { name: stringValue(value.name) ?? stringValue(spec?.name) ?? "?", hash: hashOf(stripCacheMarkers(tool)) };
      }),
      messageHashes: messages.map((message) => hashOf(stripCacheMarkers(message))),
      cachedMessageCount,
      ttlMs,
      thinking: thinkingDescription,
      thinkingCacheNeutral: thinkingChangesPreserveCache(route) ? true : undefined,
    };
  }
  return { kind: "unknown", toolHashes: [], messageHashes: [] };
}

function isEffortThinking(value: string | undefined): boolean {
  return value?.startsWith("thinking effort ") === true;
}

function thinkingCause(prev: RequestFingerprint, cur: RequestFingerprint): CallCause {
  return { kind: "thinking", detail: `thinking changed (${prev.thinking ?? "?"} \u2192 ${cur.thinking ?? "?"})` };
}

/**
 * The effort change the cache-key diff withheld because the route's contract calls it
 * neutral. Lineage keeps treating such requests as one prefix; the resolved cause must
 * still name the change, or a miss on that route could never charge it and the bill
 * would never outrank the contract.
 */
export function withheldThinkingCause(
  prev: RequestFingerprint | undefined,
  cur: RequestFingerprint,
): CallCause | undefined {
  if (!prev || prev.thinking === cur.thinking || cur.thinkingCacheNeutral !== true) return undefined;
  return isEffortThinking(prev.thinking) && isEffortThinking(cur.thinking) ? thinkingCause(prev, cur) : undefined;
}

// --- forensics: name the first divergent prefix segment --------------------------------

export function diffFingerprints(prev: RequestFingerprint, cur: RequestFingerprint): CallCause | undefined {
  if (prev.model && cur.model && prev.model !== cur.model) {
    return { kind: "model", detail: `model switched ${prev.model} \u2192 ${cur.model}` };
  }
  if (prev.systemHash !== cur.systemHash) {
    return { kind: "system", detail: "system prompt changed" };
  }
  const prevTools = new Map(prev.toolHashes.map((tool) => [tool.name, tool.hash]));
  const curTools = new Map(cur.toolHashes.map((tool) => [tool.name, tool.hash]));
  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const [name, hash] of curTools) {
    if (!prevTools.has(name)) added++;
    else if (prevTools.get(name) !== hash) modified++;
  }
  for (const name of prevTools.keys()) if (!curTools.has(name)) removed++;
  if (added || removed || modified) {
    const parts: string[] = [];
    if (added) parts.push(`+${added} added`);
    if (removed) parts.push(`${removed} removed`);
    if (modified) parts.push(`${modified} modified`);
    return { kind: "tools", detail: `tools changed (${parts.join(", ")})` };
  }
  // Before history: a thinking change is the root cause; any history-rendering churn it
  // drags along (e.g. thinking blocks stripped on disable) is a side effect.
  const cacheSafeEffortChange = cur.thinkingCacheNeutral === true &&
    isEffortThinking(prev.thinking) && isEffortThinking(cur.thinking);
  if (prev.thinking !== cur.thinking && !cacheSafeEffortChange) return thinkingCause(prev, cur);
  // History: the previous request's cached messages must be a prefix of the current ones.
  const cached = prev.cachedMessageCount ?? prev.messageHashes.length;
  const checkable = Math.min(cached, cur.messageHashes.length);
  for (let i = 0; i < checkable; i++) {
    if (prev.messageHashes[i] !== cur.messageHashes[i]) {
      return { kind: "history", detail: `history rewritten at message ${i + 1} of ${prev.messageHashes.length}` };
    }
  }
  if (cur.messageHashes.length < cached) {
    return { kind: "history", detail: `history truncated (${prev.messageHashes.length} \u2192 ${cur.messageHashes.length} messages)` };
  }
  return undefined;
}

// --- classification --------------------------------------------------------------------

export interface ClassifyInput {
  isFirst: boolean;
  gapMs?: number;
  window?: CacheWindow;
  usage: UsageLike;
  expectedRead: number;
  /** expectedRead is denominated in a previous model's tokenizer (model switch). */
  modelSwitched?: boolean;
  compacted?: boolean;
  fingerprintCause?: CallCause;
  /** When a shortfall within the hit share still counts as a loss. Absent: the share decides alone. */
  material?: Materiality;
}

export function classifyCall(args: ClassifyInput): CallClassification {
  if (args.isFirst || args.expectedRead <= 0) {
    return { kind: "cold", cause: { kind: "cold", detail: "cold start" } };
  }
  // After a model switch the stored expectation is in the previous model's currency;
  // this call's own prompt is the only same-currency denominator, so the ratio becomes
  // "how much of this prompt was already cached".
  const expected = args.modelSwitched
    ? args.usage.input + args.usage.cacheRead + args.usage.cacheWrite
    : args.expectedRead;
  const ratio = expected > 0 ? args.usage.cacheRead / expected : 0;
  // After a model switch the expectation is this call's own prompt, so what was not read
  // is new content as well as lost cache; the share decides alone.
  const mostlyRead = ratio >= HIT_RATIO;
  if (mostlyRead && (args.modelSwitched || !materialLoss(expected - args.usage.cacheRead, args.material))) {
    return { kind: "hit" };
  }

  let cause: CallCause;
  const idleCause = expiryCause(args.window, args.gapMs);
  if (args.compacted) {
    cause = { kind: "compaction", detail: "compaction rewrote history" };
  } else if (args.fingerprintCause) {
    // A window that no longer vouches for warmth shares the blame: a reached contract
    // or maximum, or a minimum floor passed (which proves nothing either way).
    const lapse = pastWindow(args.window, args.gapMs)
      ? args.window?.kind === "maximum" || args.window?.kind === "bounded" ? "retention maximum reached" : "TTL reached"
      : (args.window?.kind === "minimum" || args.window?.kind === "bounded") && !withinWarmPromise(args.window, args.gapMs)
        ? `${formatDuration(args.window.minMs)} minimum passed`
        : undefined;
    cause = lapse === undefined
      ? args.fingerprintCause
      : { ...args.fingerprintCause, detail: `${args.fingerprintCause.detail} (also ${lapse})` };
  } else if (idleCause) {
    cause = idleCause;
  } else {
    // No cause is invented, but a break while the provider still promised the entry is worth
    // saying: the request changed in a way no hook showed, or the provider dropped the entry.
    const window = args.window;
    const promised = !withinWarmPromise(window, args.gapMs) || args.gapMs === undefined ? undefined
      : window?.kind === "contract" ? `${formatDuration(window.ttlMs)} TTL`
      : window?.kind === "minimum" || window?.kind === "bounded" ? `${formatDuration(window.minMs)} minimum` : undefined;
    cause = {
      kind: "unknown",
      detail: promised === undefined || args.gapMs === undefined
        ? "unknown (provider did not expose why)"
        : `unknown (provider did not expose why; ${formatDuration(args.gapMs)} into a ${promised})`,
    };
  }
  if (mostlyRead) return { kind: "partial", cause, shortfall: true };
  return { kind: ratio <= MISS_RATIO ? "miss" : "partial", cause };
}
