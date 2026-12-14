// Summaries (design language §9.15, experimental): gists of cut commands and thinking.
// Off unless the user's own config enables them; cached gists live in session entries.
import { createHash, randomUUID } from "node:crypto";
import type { Usage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, SessionEntry } from "@earendil-works/pi-coding-agent";

import { isJsonObject } from "../_lib/boundary.ts";
import { configPaths, readJsonConfig } from "../_lib/config.ts";
import {
  SIDE_CALL_ENTRY,
  summaryCostStatus,
  SUMMARY_ENTRY,
  SUMMARY_USAGE_ENTRY,
  SUMMARY_USAGE_KIND,
  type SummarySideCallRecord,
  type SummaryUsageRecord,
} from "./summary-usage.ts";

export type GistKind = "command" | "thinking";
const DEFAULT_MODEL = "openai-codex/gpt-6-luna";
// agent-default (not a user rule): 2026-10-18. Batches of up to 8 items, gathered for
// 250 ms; at most 4000 characters of each item and 120 of each gist.
const BATCH = 8;
const GATHER_MS = 250;
// agent-default (not a user rule): 2026-10-23. Up to 4 batches in flight at once.
const IN_FLIGHT = 4;
const INPUT_MAX = 4000;
const GIST_MAX = 120;

const SYSTEM = `You write gists for the transcript of a coding agent, so a reader skimming it knows what a line holds without reading it. You get a JSON list of items, each with an id, a kind and its text. Reply with one JSON object mapping every id to its gist.

A gist is at most 60 characters, plain words, lowercase, no full stop, no quotes.
- kind "command" is a shell command: say what it does, verb first, present tense, naming what it acts on ("lints, type-checks and commits slack-bridge"). Do not claim it worked.
- kind "thinking" is the agent's reasoning: say what it works out or decides ("checks whether the push landed before merging").`;

type Item = { key: string; kind: GistKind; text: string };
type Summarize = (kind: GistKind, text: string, settled: boolean) => string | undefined;
let summarize: Summarize | undefined;

/** Return a cached gist, or queue settled text for the next batch when enabled. */
export function gistFor(kind: GistKind, text: string, settled: boolean): string | undefined {
  return summarize?.(kind, text, settled);
}

type AppendUsage = (record: { kind: string; provider: string; model: string; usage: Usage }) => void;

/** Pi's `appendUsage` where the host has it; older hosts leave summary costs to Traceline. */
function hostAppendUsage(pi: ExtensionAPI): AppendUsage | undefined {
  // The locked dev Pi predates `pi.appendUsage(record)`, so its type cannot name it;
  // tests/traceline/summary-usage.test.ts covers hosts with and without it.
  const appendUsage: unknown = "appendUsage" in pi ? pi.appendUsage : undefined;
  if (typeof appendUsage !== "function") return undefined;
  return (record) => { appendUsage.call(pi, record); };
}

function latestMessageId(branch: readonly SessionEntry[]): string | null {
  for (let index = branch.length - 1; index >= 0; index--) {
    if (branch[index]!.type === "message") return branch[index]!.id;
  }
  return null;
}

/** Install summaries for the TUI owner's sessions; headless children leave them alone. */
export function installSummaries(pi: ExtensionAPI, owns: () => boolean, changed: () => void): void {
  let stop: (() => void) | undefined;
  pi.on("session_start", (_event, ctx) => {
    if (!owns()) return;
    stop?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const updateCosts = (): void => ctx.ui.setStatus("traceline-summaries", summaryCostStatus(ctx.sessionManager.getEntries()));
    updateCosts();
    stop = () => {
      stopped = true;
      clearTimeout(timer);
      summarize = undefined;
      ctx.ui.setStatus("traceline-summaries", undefined);
      stop = undefined;
    };
    const name = readJsonConfig(configPaths("pi-traceline", ctx.cwd)[0]!, (value) => {
      const summaries = isJsonObject(value) ? value.summaries : undefined;
      if (summaries === true) return DEFAULT_MODEL;
      return isJsonObject(summaries) && typeof summaries.model === "string" ? summaries.model : undefined;
    });
    if (!name) return;
    const [provider, ...id] = name.split("/");
    const model = ctx.modelRegistry.find(provider!, id.join("/"));
    if (!model) {
      if (ctx.hasUI) ctx.ui.notify(`traceline summaries are off: no model ${name}`, "warning");
      return;
    }
    const appendUsage = hostAppendUsage(pi);
    const gists = new Map<string, string | undefined>();
    const waiting: Item[] = [];
    let asking = 0;
    for (const entry of ctx.sessionManager.getEntries()) {
      if (entry.type !== "custom" || entry.customType !== SUMMARY_ENTRY || !isJsonObject(entry.data)) continue;
      const { key, gist } = entry.data;
      if (typeof key === "string" && typeof gist === "string") gists.set(key, gist);
    }
    const ask = async (batch: Item[]): Promise<void> => {
      asking++;
      try {
        const items = batch.map(({ kind, text }, index) => ({ id: String(index + 1), kind, text }));
        const request = { requestId: randomUUID(), model: `${model.provider}/${model.id}`, items: batch.length };
        const parentTurnId = latestMessageId(ctx.sessionManager.getBranch());
        pi.appendEntry<SummaryUsageRecord>(SUMMARY_USAGE_ENTRY, { ...request, phase: "started" });
        updateCosts();
        let value: unknown;
        try {
          const launched = Date.now();
          // A standalone batch shares no prefix with a later one, so a cache write is waste.
          const answer = await ctx.modelRegistry.streamSimple(model, {
            systemPrompt: SYSTEM,
            messages: [{ role: "user", content: JSON.stringify(items), timestamp: launched }],
          }, { reasoning: "low", cacheRetention: "none" }).result();
          if (stopped) return;
          const latencyMs = Date.now() - launched;
          const usage = answer.usage;
          const text = answer.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("");
          // Pi can turn a provider failure into an answer with placeholder zero usage.
          // Without token or cost evidence, the request's cost stays unknown.
          if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0 || usage.totalTokens > 0 || usage.cost.total > 0) {
            if (appendUsage) {
              // Pi counts this usage in its own total; the side-call record settles the request.
              appendUsage({ kind: SUMMARY_USAGE_KIND, provider: answer.provider, model: answer.model, usage });
              pi.appendEntry<SummarySideCallRecord>(SIDE_CALL_ENTRY, {
                kind: SUMMARY_USAGE_KIND,
                provider: answer.provider,
                model: answer.model,
                parentTurnId,
                latencyMs,
                response: text,
                stopReason: answer.stopReason,
                requestId: request.requestId,
              });
            } else {
              pi.appendEntry<SummaryUsageRecord>(SUMMARY_USAGE_ENTRY, { ...request, phase: "reported", usage, stopReason: answer.stopReason });
            }
            updateCosts();
          }
          value = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
        } catch {
          // A failed request or unreadable reply answers nothing; do not ask again.
          return;
        }
        if (!isJsonObject(value)) return;
        let added = false;
        for (const [index, { key }] of batch.entries()) {
          const raw = value[String(index + 1)];
          if (typeof raw !== "string" || !raw.trim()) continue;
          // Plain words only: a control character in a reply would reach the terminal.
          const gist = raw.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, GIST_MAX);
          gists.set(key, gist);
          pi.appendEntry(SUMMARY_ENTRY, { key, gist, model: request.model, requestId: request.requestId });
          added = true;
        }
        if (added) changed();
      } finally {
        asking--;
        gather();
      }
    };
    const gather = (): void => {
      if (stopped || timer || asking >= IN_FLIGHT || waiting.length === 0) return;
      timer = setTimeout(() => {
        timer = undefined;
        while (asking < IN_FLIGHT && waiting.length > 0) void ask(waiting.splice(0, BATCH));
      }, GATHER_MS);
    };
    summarize = (kind, text, settled) => {
      const key = `${kind}:${createHash("sha256").update(text).digest("hex").slice(0, 32)}`;
      if (settled && !gists.has(key)) {
        gists.set(key, undefined);
        waiting.push({ key, kind, text: text.slice(0, INPUT_MAX) });
        gather();
      }
      return gists.get(key);
    };
  });
  pi.on("session_shutdown", () => stop?.());
}
