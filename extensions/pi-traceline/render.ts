// Traceline's public renderer: trace rows for tool calls outside Pi's live transcript, such as
// a saved session's, drawn with the same grammar (design language §9). Pi loads only index.ts's
// default export; this module is for other code to import. Everything else in pi-traceline is
// private and may change in any release.
import {
  createBashToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  keyHint,
  keyText,
  type Theme,
  type ToolRenderers,
} from "@earendil-works/pi-coding-agent";

import { isJsonObject } from "../_lib/boundary.ts";
import type { ToolArgsLike, ToolCallRendererLike, ToolRowLike } from "../_lib/chat.ts";
import { createTraceRows } from "./rows.ts";
import { TraceRenderCache } from "./render-cache.ts";
import { TraceTopology } from "./topology.ts";

/** A tool call as a session saves it: the assistant's call and, once it returned, its result. */
export interface TraceCall {
  /** The call's id (`toolCallId`). */
  id: string;
  /** The tool's name. */
  name: string;
  /** The call's arguments. */
  args: ToolArgsLike;
  /** The tool's result message; omit while the call runs. A saved call without one never returned. */
  result?: {
    content?: unknown;
    /** The tool's details, such as an edit's diff, as the session saved them. */
    details?: unknown;
    isError?: boolean;
    /** Calls the tool made through `ctx.executeTool()`. */
    nestedCalls?: unknown;
  };
}

export interface TraceRowsOptions {
  /** Pi's theme, which every row takes its ink from (§3). */
  theme: Theme;
  /** The session's working directory: paths and `cd` targets print relative to it (§9.4, §9.5). */
  cwd: string;
  /**
   * Whether a bash row too long for its line wraps at command boundaries (§9.8), as in Pi's
   * transcript. False keeps every row to one line. Default true.
   */
  wrap?: boolean;
  /**
   * The renderers for a tool, such as an extension tool's, when the caller has them (for
   * example from `pi.registerToolRenderer`). Pi's built-in tools need none; a tool with no
   * renderer gets traceline's own fallback.
   */
  renderers?: (toolName: string) => ToolRenderers | undefined;
}

/**
 * Trace rows for CALLS, read as one block (§9.1), at WIDTH terminal columns. Returns one entry
 * per visible row, each its lines (a row has more than one only when it wraps). A run of calls
 * that folds (§9.9) is one row, so there can be fewer rows than calls. Rows start with the
 * block's 2-space indent and rail, and stop 2 columns short of WIDTH, as in the transcript.
 * Ledgers and folds stay closed. Rendering leaves Pi's live transcript as it was.
 */
export function renderTraceRows(calls: readonly TraceCall[], width: number, options: TraceRowsOptions): string[][] {
  if (calls.length === 0) return [];
  const builtins = builtinRenderers(options.cwd);
  const rows: ToolRowLike[] = calls.map((call) => {
    const renderers = options.renderers?.(call.name) ?? builtins.get(call.name);
    return {
      toolCallId: call.id,
      toolName: call.name,
      args: call.args,
      result: call.result && { ...call.result, details: isJsonObject(call.result.details) ? call.result.details : undefined },
      isPartial: false,
      expanded: false,
      cwd: options.cwd,
      callRendererComponent: callComponent(call, renderers, options),
      render: () => [],
      setExpanded: () => {},
    };
  });
  // A surface of its own: these rows, this theme, and a cache nothing activates, so the
  // live transcript's state is never touched.
  const chat = { children: rows };
  const cache = new TraceRenderCache();
  const trace = createTraceRows({
    theme: () => options.theme,
    chat: () => chat,
    forgetChat: () => {},
    cache,
    topology: new TraceTopology(cache),
    wrap: options.wrap ?? true,
    ledgers: false,
  });
  // The transcript's blank line before a block is the caller's to place.
  return rows
    .map((row) => trace.renderTraceRow(row, Math.max(1, width)).filter((line) => line !== ""))
    .filter((lines) => lines.length > 0);
}

// Pi's built-in tools, whose renderers draw the native call line traceline builds on (§9.6).
// They depend only on cwd, so one set serves a whole session. PowerShell, newer than the
// oldest Pi this package supports, comes through options.renderers or the fallback.
const builtinCache = new Map<string, Map<string, ToolRenderers>>();
function builtinRenderers(cwd: string): Map<string, ToolRenderers> {
  let renderers = builtinCache.get(cwd);
  if (!renderers) {
    const definitions = [
      createBashToolDefinition(cwd),
      createReadToolDefinition(cwd),
      createEditToolDefinition(cwd),
      createWriteToolDefinition(cwd),
      createGrepToolDefinition(cwd),
      createFindToolDefinition(cwd),
      createLsToolDefinition(cwd),
    ];
    // SAFETY: Pi passes a row's renderCall whatever arguments the model sent, as these
    // saved calls are; each built-in renderer already reads its arguments defensively.
    renderers = new Map(definitions.map((definition) => [definition.name, definition as ToolRenderers]));
    builtinCache.clear();
    builtinCache.set(cwd, renderers);
  }
  return renderers;
}

// The call component Pi's tool row would hold, from the same render context Pi gives it
// for a finished call. A renderer that fails leaves the row to traceline's fallback.
function callComponent(call: TraceCall, renderers: ToolRenderers | undefined, options: TraceRowsOptions): ToolCallRendererLike | undefined {
  if (!renderers?.renderCall) return undefined;
  // SAFETY: Pi adds render-context fields across versions (outputPad, then key hints); this is
  // the context Pi gives a finished, collapsed call, with every field the supported Pis read.
  const context = {
    args: call.args,
    toolCallId: call.id,
    invalidate: () => {},
    lastComponent: undefined,
    state: {},
    cwd: options.cwd,
    executionStarted: true,
    argsComplete: true,
    isPartial: call.result === undefined,
    expanded: false,
    showImages: false,
    isError: call.result?.isError === true,
    durationMs: undefined,
    outputPad: 1,
    keyText,
    keyHint,
  } as Parameters<NonNullable<ToolRenderers["renderCall"]>>[2];
  try {
    return renderers.renderCall(call.args, options.theme, context);
  } catch {
    return undefined;
  }
}
