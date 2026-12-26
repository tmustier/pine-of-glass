// Break prediction at request time (before usage exists) and the session economics
// that price it. Almost every break cause is knowable when the request is sent: the
// idle gap vs TTL, pi's compact events, and the payload fingerprint diff. Predicting at
// send time lets the notice sit between the user's action and the response, where the
// causality lives, and the resolved actuals replace it in place when usage arrives.

import { expiryCause } from "./classify.ts";
import type { SwitchForecast } from "./forecast.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { MaterialityLookup } from "./ledger.ts";
import type { BreakPrediction, CacheWindow, CachemireConfig, CallCause, CallRecord, ModelRates, UsageLike } from "./types.ts";

/** The configured warning thresholds, priced at each route's own rates. */
export function materialFor(config: CachemireConfig, ctx: Pick<ExtensionContext, "modelRegistry">): MaterialityLookup {
  return ({ provider, model }) => ({
    tokens: config.missWarnTokens,
    usd: config.missWarnUsd,
    rates: provider !== undefined && model !== undefined ? ctx.modelRegistry.find(provider, model)?.cost : undefined,
  });
}

/** Whether a break that no send-time notice predicted earns one now that it is billed. */
export function worthWarning(record: CallRecord, config: CachemireConfig): boolean {
  // A shortfall is booked as a break only once it is material.
  return record.classification.shortfall === true ||
    (record.costUsd ?? 0) >= config.missWarnUsd || record.rewroteTokens >= config.missWarnTokens;
}

/** Whether a predicted break is worth a notice before the call is billed. */
export function worthPredicting(prediction: BreakPrediction, config: CachemireConfig): boolean {
  const tokens = prediction.expectedRewriteTokens ?? prediction.estimatedRewriteTokens;
  const usd = prediction.expectedUsd ?? prediction.estimatedUsd;
  // Explain explicit breaks even without a size estimate.
  return tokens === undefined || tokens >= config.missWarnTokens || (usd ?? 0) >= config.missWarnUsd;
}

export function predictBreak(args: {
  isFirst: boolean;
  compacted: boolean;
  gapMs?: number;
  window?: CacheWindow;
  expectedRead: number;
  fingerprintCause?: CallCause;
  /** The route's contract or billed evidence says effort changes keep the prefix. */
  thinkingCacheNeutral?: boolean;
  rates?: ModelRates;
  /** Target-currency estimate while a model switch is pending (issue #57). */
  switchForecast?: Pick<SwitchForecast, "estTokens" | "basis" | "targetProvider"> & { priorMayBeWarm: boolean };
}): BreakPrediction | undefined {
  // Cold starts are healthy.
  if (args.isFirst || args.expectedRead <= 0) return undefined;
  if (args.compacted) {
    // The old prefix is gone; the new one's size is unknowable until usage arrives.
    return { cause: { kind: "compaction", detail: "history compacted" } };
  }
  const sized = (cause: CallCause): BreakPrediction => ({
    cause,
    expectedRewriteTokens: args.expectedRead,
    expectedUsd: rewriteCostUsd(args.expectedRead, args.rates),
  });
  if (args.fingerprintCause) {
    // Model switches break the cache vs the *last* call for certain (caches are
    // per-model on every provider), but the stored size is denominated in the old
    // model's tokenizer — never show that number. When the shared heuristics produced
    // a target-currency estimate, claim that instead, marked est. When the target
    // model's own prior cache entry may still be warm (A→B→A), stay silent: the
    // resolved line reports the truth when usage arrives.
    if (args.fingerprintCause.kind === "model") {
      const forecast = args.switchForecast;
      if (forecast?.priorMayBeWarm) return undefined;
      if (forecast?.estTokens === undefined) return { cause: args.fingerprintCause };
      return {
        cause: args.fingerprintCause,
        estimatedRewriteTokens: forecast.estTokens,
        estimatedUsd: rewriteCostUsd(forecast.estTokens, args.rates),
        estimateBasis: forecast.basis,
        targetProvider: forecast.targetProvider,
      };
    }
    if (args.fingerprintCause.kind === "compaction") return { cause: args.fingerprintCause };
    if (args.fingerprintCause.kind === "thinking") {
      // Only an Anthropic contract window earns an in-flight claim, and not on a route
      // whose billed evidence says it holds: that silences the claim without hiding
      // the wire change from the resolved cause. The affected share of expectedRead is
      // unknowable, so the prediction stays unsized.
      return args.window?.kind === "contract" && args.thinkingCacheNeutral !== true
        ? { cause: args.fingerprintCause }
        : undefined;
    }
    return sized(args.fingerprintCause);
  }
  // Only a definite contract expiry or reached maximum earns an in-flight line.
  const idleCause = expiryCause(args.window, args.gapMs);
  return idleCause && sized(idleCause);
}

export function uncachedCostUsd(usage: UsageLike, rates?: ModelRates): number | undefined {
  if (!rates) return undefined;
  const inputTokens = usage.input + usage.cacheRead + usage.cacheWrite;
  return (inputTokens * rates.input + usage.output * rates.output) / 1_000_000;
}

export function rewriteCostUsd(tokens: number, rates?: ModelRates): number | undefined {
  if (!rates) return undefined;
  // Request-wide pricing tiers: the highest matching threshold prices the whole request.
  const tier = (rates.tiers ?? [])
    .filter((candidate) => tokens > candidate.inputTokensAbove)
    .sort((a, b) => b.inputTokensAbove - a.inputTokensAbove)[0] ?? rates;
  return (tokens * (tier.cacheWrite || tier.input)) / 1_000_000;
}

export function sessionSavings(records: CallRecord[]): { actual: number; uncached: number; saved: number; pct: number } | undefined {
  let actual = 0;
  let uncached = 0;
  for (const record of records) {
    if (record.costUsd === undefined || record.uncachedUsd === undefined) continue;
    actual += record.costUsd;
    uncached += record.uncachedUsd;
  }
  if (uncached <= 0) return undefined;
  return { actual, uncached, saved: uncached - actual, pct: (1 - actual / uncached) * 100 };
}
