// Side requests: calls an extension makes beside the agent loop, such as a session name, a
// reply to a message typed mid-run or a background check. Pi's request hooks never see them;
// each is saved in the session as a usage entry naming its kind, model and billed tokens.
//
// A side request sent on the agent's model while the agent's prompt is cached could have read
// that prefix: copying the agent's request and adding a question after it costs a cache read.
// One that pays full price for the same tokens instead is a loss, whatever the extension meant.
// A request smaller than the cached prefix cannot have carried all of it, so the expectation
// is capped at the request's own prompt and small unrelated calls stay quiet.
import type { ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { materialLoss, MISS_RATIO, pastWindow } from "./classify.ts";
import { UNKNOWN_WINDOW } from "./clock.ts";
import { materialFor } from "./economics.ts";
import type { MaterialityLookup, Route } from "./ledger.ts";
import { sessionEntryAt } from "./lineage-persistence.ts";
import { promptCacheLookup } from "./prompt-cache.ts";
import { confirmedWindow, retentionForModel } from "./retention.ts";
import { hasBilledUsage } from "../_lib/usage.ts";
import type { CachemireConfig, CacheWindow, UsageLike } from "./types.ts";

type UsageEntry = Extract<SessionEntry, { type: "usage" }>;

/** Pi's own cache refresh replays the agent's request: it is part of the agent's ledger. */
const AGENT_KINDS = new Set(["cache_warm"]);

export function isSideUsageEntry(entry: SessionEntry): entry is UsageEntry {
  return entry.type === "usage" && !AGENT_KINDS.has(entry.kind);
}

export interface SideRecord {
  entryId: string;
  at: number;
  /** The usage entry's kind: the name its extension gave the request. */
  kind: string;
  provider: string;
  model: string;
  usage: UsageLike;
  /** What the agent had cached on this model that this request was large enough to read. */
  expectedRead?: number;
  /** How long before this request finished the agent last refreshed that prefix. */
  prefixAgeMs?: number;
  /** Set when the unread part of the expectation is a material loss. */
  lost?: { kind: "partial" | "miss"; tokens: number };
  costUsd: number;
}

/** A billed route: the session saves a provider and a model with every call. */
type BilledRoute = Route & { provider: string; model: string };

interface AgentPrefix {
  route: BilledRoute;
  promptTokens: number;
  at: number;
  window: CacheWindow;
}

export interface SideLedgerOptions {
  /** The retention window a billed agent call confirmed on its route. */
  windowFor: (route: BilledRoute, usage: UsageLike) => CacheWindow | undefined;
  materialFor: MaterialityLookup;
}

/** The windows and thresholds the agent's own calls are judged by. */
export function sideLedgerOptions(config: CachemireConfig, ctx: Pick<ExtensionContext, "modelRegistry">): SideLedgerOptions {
  const promptCacheFor = promptCacheLookup(ctx);
  return {
    windowFor: (route, usage) => confirmedWindow(
      retentionForModel(route.provider, route.model, route.api, { promptCache: promptCacheFor(route.provider, route.model) }),
      usage,
    ),
    materialFor: materialFor(config, ctx),
  };
}

/** Every side request on a branch, judged against the agent prefix cached when it ran. */
export function sideRecords(entries: readonly SessionEntry[], options: SideLedgerOptions): SideRecord[] {
  const records: SideRecord[] = [];
  let prefix: AgentPrefix | undefined;
  for (const entry of entries) {
    if (entry.type === "compaction") {
      // The agent's next request starts from the summary; nothing sent before it can be read.
      prefix = undefined;
      continue;
    }
    const call = entry.type === "message"
      ? entry.message.role === "assistant" ? entry.message : undefined
      : entry.type === "usage" && !isSideUsageEntry(entry) ? entry : undefined;
    if (call) {
      if (!hasBilledUsage(call.usage)) continue;
      const sameModel = prefix?.route.provider === call.provider && prefix?.route.model === call.model;
      // Pi saves no API on a cache refresh; one that repeats the agent's model used its API.
      const route = { provider: call.provider, model: call.model, api: "api" in call ? call.api : sameModel ? prefix?.route.api : undefined };
      const { usage } = call;
      prefix = {
        route,
        promptTokens: usage.input + usage.cacheRead + usage.cacheWrite,
        at: sessionEntryAt(entry),
        window: options.windowFor(route, usage) ?? UNKNOWN_WINDOW,
      };
      continue;
    }
    if (!isSideUsageEntry(entry) || !hasBilledUsage(entry.usage)) continue;
    const { usage } = entry;
    const at = sessionEntryAt(entry);
    const record: SideRecord = {
      entryId: entry.id, at, kind: entry.kind, provider: entry.provider, model: entry.model, usage, costUsd: usage.cost.total,
    };
    records.push(record);
    if (!prefix || prefix.route.provider !== entry.provider || prefix.route.model !== entry.model) continue;
    const prefixAgeMs = at - prefix.at;
    if (pastWindow(prefix.window, prefixAgeMs)) continue;
    const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
    record.expectedRead = Math.min(prefix.promptTokens, prompt);
    record.prefixAgeMs = prefixAgeMs;
    const tokens = record.expectedRead - usage.cacheRead;
    // A small request that read nothing lost nothing worth a notice: only a material loss counts.
    if (!materialLoss(tokens, options.materialFor(prefix.route))) continue;
    record.lost = { kind: usage.cacheRead <= record.expectedRead * MISS_RATIO ? "miss" : "partial", tokens };
  }
  return records;
}

export interface SideSyncState {
  sides: SideRecord[];
  seenSideEntryIds: Set<string>;
}

/** Losses among the side requests saved since the last look, each with the session's count and cost so far. */
export function newSideLosses(
  state: SideSyncState,
  sessionManager: ExtensionContext["sessionManager"],
  options: SideLedgerOptions,
): Array<{ record: SideRecord; soFar: { count: number; usd: number } }> {
  return syncSideEntries(state, sessionManager, options).filter((record) => record.lost).map((record) => {
    const lost = state.sides.slice(0, state.sides.indexOf(record) + 1).filter((side) => side.lost);
    return { record, soFar: { count: lost.length, usd: lost.reduce((sum, side) => sum + side.costUsd, 0) } };
  });
}

/** Read side requests saved since the last look. Returns the ones not seen before. */
export function syncSideEntries(
  state: SideSyncState,
  sessionManager: ExtensionContext["sessionManager"],
  options: SideLedgerOptions,
): SideRecord[] {
  const branch = sessionManager.getBranch();
  const onBranch = branch.filter((entry) => isSideUsageEntry(entry) && hasBilledUsage(entry.usage));
  // Tree navigation changes the branch without adding an entry.
  if (onBranch.length === state.sides.length && onBranch.every((entry, index) => state.sides[index]?.entryId === entry.id)) return [];
  state.sides = sideRecords(branch, options);
  const unseen = state.sides.filter((record) => !state.seenSideEntryIds.has(record.entryId));
  for (const record of unseen) state.seenSideEntryIds.add(record.entryId);
  return unseen;
}
