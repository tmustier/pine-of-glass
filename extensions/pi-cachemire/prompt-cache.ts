// Pi's per-model prompt cache lifetimes (`Model.promptCache`, seconds per retention tier).
// Providers that send requests Pi never sees, such as pi-claude-code, declare there the
// lifetime they write; models.json `modelOverrides` can override it.
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isJsonObject } from "../_lib/boundary.ts";
import { TTL_LONG_MS, TTL_SHORT_MS } from "./classify.ts";

/** Declared lifetimes in ms per tier; `null` marks a tier whose value is not a lifetime. */
export type PromptCacheTiers = { short?: number | null; long?: number | null };

/** Finds a route's current Pi model record, for evidence the session entry lacks. */
export type PromptCacheLookup = (provider: string, model: string) => PromptCacheTiers | undefined;

function tierMs(seconds: unknown): number | null | undefined {
  if (seconds === undefined) return undefined;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

export function parsePromptCache(value: unknown): PromptCacheTiers | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value)) return { short: null, long: null };
  return { short: tierMs(value.short), long: tierMs(value.long) };
}

export function promptCacheLookup(ctx: Pick<ExtensionContext, "modelRegistry">): PromptCacheLookup {
  return (provider, model) => parsePromptCache(ctx.modelRegistry.find(provider, model)?.promptCache);
}

/**
 * Claude Code's lifetime for the tier Pi sends by default, as pi-ai's `getPromptCacheTtlMs`
 * (Pi 1.10+) picks it: the declared 5-minute or 1-hour contract, the audited 1-hour
 * rewrite when the model declares nothing, and unknown for any other lifetime.
 */
export function claudeCodeTtlMs(
  promptCache: PromptCacheTiers | undefined,
  env: Record<string, string | undefined>,
): number | undefined {
  const declared = promptCache?.[env.PI_CACHE_RETENTION === "long" ? "long" : "short"];
  if (declared === undefined) return TTL_LONG_MS;
  return declared === TTL_SHORT_MS || declared === TTL_LONG_MS ? declared : undefined;
}
