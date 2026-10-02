import {
  builtInHeuristicForModel,
  estimateCharsAsTokens,
  fallbackHeuristicNumbers,
  type ModelSummary,
} from "./heuristics.ts";
import { estimateToolListTokens, type ToolDefinition } from "./tool-payloads.ts";

// Pi's compaction estimator uses the same flat cost for every retained image.
export const ESTIMATED_IMAGE_CHARS = 4800;

export type TargetModel = ModelSummary & {
  /** Model input modalities; images are placeholdered for non-vision targets. */
  input?: readonly string[];
};

// Callers pass convertToLlm() output (pi-ai Message[]), typed structurally so _lib
// carries no pi-ai type dependency; the cast at that seam is the boundary.
export type ForecastBlock = {
  type: string;
  mimeType?: string;
  data?: string;
  text?: string;
  thinking?: string;
  thinkingSignature?: string;
  redacted?: boolean;
  id?: string;
  name?: string;
  arguments?: unknown;
  thoughtSignature?: string;
};

export type ForecastMessage = {
  role: string;
  content: string | ForecastBlock[];
  sections?: Record<string, string | null>;
  provider?: string;
  api?: string;
  model?: string;
  stopReason?: string;
};

interface HistoryForecast {
  textChars: number;
  keptReasoningChars: number;
  imageChars: number;
  imageTokens: number;
}

// pi's transformMessages placeholders for non-vision targets, by message role.
const NON_VISION_USER_PLACEHOLDER_CHARS = "(image omitted: model does not support images)".length;
const NON_VISION_TOOL_PLACEHOLDER_CHARS = "(tool image omitted: model does not support images)".length;

function openAIPngImageTokens(block: ForecastBlock, target: TargetModel): number | undefined {
  if (target.api !== "openai-responses" || block.mimeType !== "image/png" || !block.data) return undefined;
  const header = Buffer.from(block.data.slice(0, 32), "base64");
  if (header.length < 24 || header.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    header.toString("ascii", 12, 16) !== "IHDR") return undefined;
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  if (!width || !height) return undefined;
  // agent-default (not a user rule): 2026-10-01. Measured Astra input deltas for
  // 512px, 1024px and 2000x1250 PNGs track 32px patches at ~1.2 tokens each.
  return Math.ceil(Math.ceil(width / 32) * Math.ceil(height / 32) * 1.2);
}

export function forecastHistoryForTarget(messages: readonly ForecastMessage[], target: TargetModel): HistoryForecast {
  const visionTarget = target.input?.includes("image") ?? true;
  const forecast: HistoryForecast = { textChars: 0, keptReasoningChars: 0, imageChars: 0, imageTokens: 0 };
  // Pi stores named system-prompt sections separately from content. Resolve
  // updates to their effective values instead of counting superseded versions.
  const sections = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "system") {
      for (const [name, value] of Object.entries(message.sections ?? {})) {
        if (value === null) sections.delete(name);
        else sections.set(name, value);
      }
    }
    if (message.role === "assistant") {
      if (message.stopReason === "error" || message.stopReason === "aborted") continue;
      const isSame = message.provider === target.provider && message.api === target.api && message.model === target.id;
      for (const block of Array.isArray(message.content) ? message.content : []) {
        if (block.type === "thinking") {
          const signature = block.thinkingSignature;
          const readable = block.thinking ?? "";
          if (block.redacted) {
            if (isSame && signature !== undefined) forecast.keptReasoningChars += signature.length;
            continue;
          }
          if (isSame) {
            if (signature !== undefined) forecast.keptReasoningChars += signature.length;
            else if (readable.trim().length > 0) forecast.keptReasoningChars += readable.length;
          } else if (readable.trim().length > 0) {
            forecast.textChars += readable.length;
          }
          continue;
        }
        if (block.type === "toolCall") {
          forecast.textChars += JSON.stringify({ id: block.id, name: block.name, arguments: block.arguments }).length;
          if (isSame && block.thoughtSignature !== undefined) forecast.keptReasoningChars += block.thoughtSignature.length;
          continue;
        }
        if (block.type === "text") forecast.textChars += (block.text ?? "").length;
      }
      continue;
    }
    if (!Array.isArray(message.content)) {
      forecast.textChars += message.content.length;
      continue;
    }
    const placeholderChars = message.role === "toolResult"
      ? NON_VISION_TOOL_PLACEHOLDER_CHARS
      : NON_VISION_USER_PLACEHOLDER_CHARS;
    let inImageRun = false;
    for (const block of message.content) {
      if (block.type === "image") {
        if (visionTarget) {
          const tokens = openAIPngImageTokens(block, target);
          if (tokens === undefined) forecast.imageChars += ESTIMATED_IMAGE_CHARS;
          else forecast.imageTokens += tokens;
        } else if (!inImageRun) forecast.imageChars += placeholderChars;
        inImageRun = true;
        continue;
      }
      inImageRun = false;
      if (block.type === "text") forecast.textChars += (block.text ?? "").length;
    }
  }
  for (const value of sections.values()) forecast.textChars += value.length;
  return forecast;
}

export function forecastTargetPrompt(args: {
  history: readonly ForecastMessage[];
  systemPromptChars: number;
  tools: ToolDefinition[];
  target: TargetModel;
}) {
  const heuristic = builtInHeuristicForModel(args.target) ?? fallbackHeuristicNumbers();
  const counts = forecastHistoryForTarget(args.history, args.target);
  const historyChars = counts.textChars + counts.keptReasoningChars + counts.imageChars;
  return {
    tokens:
      estimateCharsAsTokens(args.systemPromptChars, heuristic.textDenominator) +
      estimateToolListTokens(args.tools, heuristic) +
      estimateCharsAsTokens(historyChars, heuristic.sessionDenominator) +
      counts.imageTokens,
    heuristic,
  };
}
