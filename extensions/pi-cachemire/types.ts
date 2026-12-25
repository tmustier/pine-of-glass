export interface UsageLike {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
}

export interface ModelRates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Request-wide pricing tiers (mirrors pi-ai's ModelCost): the highest matching
   * inputTokensAbove threshold prices the whole request. */
  tiers?: Array<{ inputTokensAbove: number; input: number; output: number; cacheRead: number; cacheWrite: number }>;
}

export interface RequestFingerprint {
  kind: "anthropic" | "openai-responses" | "unknown";
  model?: string;
  systemHash?: string;
  toolHashes: Array<{ name: string; hash: string }>;
  messageHashes: string[];
  /** Messages through the last cache marker, on routes that cache only through markers. */
  cachedMessageCount?: number;
  ttlMs?: number;
  /** Canonical thinking/reasoning wire parameters. */
  thinking?: string;
  /** The active route promises that effort changes leave the cached prefix intact. */
  thinkingCacheNeutral?: true;
}

export type CauseKind =
  | "cold" | "ttl" | "compaction" | "model" | "thinking" | "system"
  | "tools" | "history" | "restored" | "unknown";

export interface CallCause { kind: CauseKind; detail: string }

export type CallClassification =
  | { kind: "hit"; cause?: never; shortfall?: never }
  | {
    kind: "cold" | "partial" | "miss";
    cause: CallCause;
    /** Most of the expectation was read; the call is a break only because the rest is a material loss. */
    shortfall?: true;
  };

/** The loss, in tokens or in dollars, from which unread cache is worth a notice. */
export interface Materiality {
  tokens: number;
  usd: number;
  /** Without rates only the token threshold applies. */
  rates?: ModelRates;
}

/** Billed verdict on one effort-to-effort change: the usage, not the keystroke, decides. */
export interface ThinkingEvidence {
  /** Wire efforts at the previous billed call and at this one. */
  from: string;
  to: string;
  held: boolean;
  cacheRead: number;
  expectedRead: number;
}

export interface CallRecord {
  index: number;
  at: number;
  /** Request-start anchor; `at` is response end. Absent on restored records. */
  requestAt?: number;
  gapMs?: number;
  usage: UsageLike;
  expectedRead: number;
  classification: CallClassification;
  rewroteTokens: number;
  /** Usage arrived through a different model identity than the tracked expectation:
   * expectedRead is denominated in the previous model's tokenizer and must never be
   * composed with this call's counts (design language §7). */
  switched?: true;
  postCompaction?: { modelSwitched: boolean };
  /** This call billed an effort change on the same route as the previous one. */
  thinkingChange?: ThinkingEvidence;
  costUsd?: number;
  uncachedUsd?: number;
  /** Pi's persisted background cache refresh rather than an agent-loop response. */
  warm?: true;
  restored?: true;
}

export interface RunAggregate {
  startedAt: number;
  calls: number;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  costUsd: number;
}

export interface CachemireConfig {
  debug: boolean;
  widget: boolean;
  turnSummary: boolean;
  turnSummaryMinCalls: number;
  missWarnings: boolean;
  missWarnUsd: number;
  missWarnTokens: number;
}

export type CacheWindow =
  | {
    kind: "contract";
    ttlMs: number;
    source: "observed" | "inferred";
    /** Measured time past ttlMs during which the provider still serves reads. */
    graceMs?: number;
  }
  | { kind: "minimum"; minMs: number }
  | { kind: "maximum"; maxMs: number }
  | { kind: "bounded"; minMs: number; maxMs: number }
  | { kind: "unknown" };

export interface BreakPrediction {
  cause: CallCause;
  /** Last provider-known prompt size; absent when token currency or the new prefix is unknown. */
  expectedRewriteTokens?: number;
  expectedUsd?: number;
  /** Heuristic size in the *target* currency for model switches (issue #57); rendered
   * with ~/est wording, never as a provider-exact count. */
  estimatedRewriteTokens?: number;
  /** Destination of the uncached send: the target model's provider. */
  targetProvider?: string;
  estimatedUsd?: number;
  /** Gateway routes may transform the request upstream: demote the wording. */
  estimateBasis?: "direct" | "gateway";
}

/** One provider-billed request anchored to the session path it serialized. */
export interface CacheLineageSnapshot {
  /** Last persisted session entry included in this provider request. */
  requestLeafId: string | null;
  /** Assistant response entry created by the request, linked after message persistence. */
  responseEntryId?: string;
  responseAt: number;
  requestAt: number;
  /** When the provider began responding; live calls only, because Pi does not persist it. */
  responseStartAt?: number;
  promptTokens: number;
  provider?: string;
  model?: string;
  /** Wire API that billed this call; same id via a different api is a different cache. */
  api?: string;
  fingerprint?: RequestFingerprint;
  window?: CacheWindow;
}

export interface ResolvedCacheLineage {
  baseline?: CacheLineageSnapshot;
  refresh?: CacheLineageSnapshot;
  compatible: CacheLineageSnapshot[];
  cause?: CallCause;
}
