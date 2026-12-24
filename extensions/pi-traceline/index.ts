import type { ExtensionAPI, ExtensionUIContext, Theme } from "@earendil-works/pi-coding-agent";
import { type KeyId, type TUI } from "@earendil-works/pi-tui";
import { stripAnsi, terminalSafeLines } from "../_lib/ansi.ts";
import { captureTui } from "../_lib/capture.ts";
import {
  findChatContainer,
  isAssistantRow,
  isNoticeRow,
  isToolRow,
  type AssistantRowPrototypeLike,
  type ContainerLike,
  type NoticeRowLike,
  type ToolRowLike,
} from "../_lib/chat.ts";
import { configPaths, readJsonConfig } from "../_lib/config.ts";
import {
  ink,
} from "../_lib/style.ts";
import { statusTone } from "./row-status.ts";
import {
  drillDecorateNativeRow,
  drillRenderKey,
  enterDrillMode,
  exitDrillMode,
} from "./drill.ts";
import { handleDrillTerminalInput } from "./drill-input.ts";
import { installTraceMouse, resetRevealedFolds, revealRenderKey, type TraceMousePrototype } from "./click.ts";
import {
  installAssistantCacheHook,
  installContainerCacheHooks,
  objectCacheKey,
} from "./cache-hooks.ts";
import { clearNestedCaptures, recordNestedEnd, recordNestedStart } from "./nested-calls.ts";
import { ledgerLines } from "./ledger.ts";
import { noticeBody } from "./notice-rows.ts";
import { installRowMouse, type RowLayout } from "./row-mouse.ts";
import { patchPiRowClasses } from "./row-classes.ts";
import { installVocabulary } from "./vocabulary-layers.ts";
import { installSummaries } from "./summaries.ts";
import { TraceRenderCache } from "./render-cache.ts";
import { TraceTopology, chatChildrenOf, isExpandedToolRow, resetChatChildren } from "./topology.ts";
import {
  captureWriteCallSnapshot,
  clearWriteCallSnapshots,
} from "./write-diff.ts";
import { installThinkingPreviews } from "./thinking-preview.ts";
import { handleThinkingToggleTerminalInput, startCompact } from "./thinking-toggle.ts";
import { suppressThinkingToggleStatus } from "./status-line.ts";
import { createTracelineTuiOwner } from "./tui-owner.ts";
import { parseTracelineConfig, type TracelineConfig } from "./traceline-config.ts";
import { createTraceRows, TOOL_AFTER_BULLET, TOOL_BULLET, TOOL_PREFIX_VISIBLE_WIDTH } from "./rows.ts";

/** Compact trace rendering; see docs/design-language.md §9. */

type TracelineGlobal = typeof globalThis & {
  __tracelinePatchVersion?: number;
  __tracelineTui?: TUI;
  __tracelineChat?: ContainerLike;
  __tracelineGetTheme?: () => Theme | undefined;
  __tracelineAssistantPatchVersion?: number;
  __tracelineRenderCache?: TraceRenderCache;
};
const g = globalThis as TracelineGlobal;
const renderCache = g.__tracelineRenderCache ??= new TraceRenderCache();
const topology = new TraceTopology(renderCache);
function topologyChanged(): void { if (g.__tracelineChat) topology.changed(g.__tracelineChat); }

const TOOL_ROW_PATCH_VERSION = 31;
const ASSISTANT_ROW_PATCH_VERSION = 8;

// --- theme-derived ink (design language §3) --------------------------------------------
// Before session_start (and in unit tests without a UI), ink falls back to basic ANSI.

function currentTheme(): Theme | undefined {
  return g.__tracelineGetTheme?.();
}

// --- chat container (holds assistant + tool rows as siblings) -------------------------
// Structural detection (isToolRow / isAssistantRow / findChatContainer) lives in _lib
// and is shared across the extension family.

function chatChildren(): unknown[] | undefined {
  let chat = g.__tracelineChat;
  if (!chat) {
    chat = g.__tracelineTui ? findChatContainer(g.__tracelineTui) : undefined;
    g.__tracelineChat = chat;
  }
  return chatChildrenOf(chat);
}

// --- reasoning-visibility = source of truth for tool collapse -------------------------

// Follow Pi's live reasoning state; use native rendering until an assistant exists.
// `chat.children` is not side-effect free everywhere: pi-bolt's TranscriptContainer
// renders its pending entries inside the getter, which re-enters row rendering and
// this function. Return the last resolved value on re-entry instead of recursing.
let thinkingHiddenDepth = 0;
let lastThinkingHidden = false;
function thinkingHidden(): boolean {
  if (thinkingHiddenDepth > 0) return lastThinkingHidden;
  thinkingHiddenDepth++;
  try {
    chatChildren();
    const chat = g.__tracelineChat;
    lastThinkingHidden = chat ? topology.prepare(chat).lastAssistant?.hideThinkingBlock ?? false : false;
    return lastThinkingHidden;
  } finally {
    thinkingHiddenDepth--;
  }
}

// The live transcript's rows: Pi's chat, its theme, and the cache its renders collect into.
const live = createTraceRows({
  theme: currentTheme,
  chat: () => {
    chatChildren();
    return g.__tracelineChat;
  },
  forgetChat: () => { g.__tracelineChat = undefined; resetChatChildren(); },
  cache: renderCache,
  topology,
  wrap: true,
  ledgers: true,
});
const {
  charSuffix, composedFacts, fitTraceLine, foldedReadLines, foldedRepetitionLine, leadingBlank, ledgerView,
  railPrefix, readRun, renderTraceRow, repetitionRun, rowLines,
} = live;

const adoptNoticeRow = (child: unknown) => isNoticeRow(child) && patchNoticePrototype(Object.getPrototypeOf(child));
function patchNoticePrototype(proto: Parameters<typeof installRowMouse<NoticeRowLike, RowLayout>>[0]): boolean {
  const patched = installRowMouse<NoticeRowLike, RowLayout>(proto, {
    renderTrace(row, width) {
      if (!thinkingHidden() || row._expanded) return undefined;
      const theme = currentTheme();
      const { body, chars } = noticeBody(row, theme);
      const bullet = theme ? theme.fg("customMessageLabel", TOOL_BULLET) : TOOL_BULLET;
      const line = fitTraceLine(railPrefix(bullet), body, charSuffix(chars), 0, width);
      const lines = leadingBlank(row) ? ["", line] : [line];
      return { lines, plain: lines.map(stripAnsi) };
    },
    click(row) {
      if (!thinkingHidden()) return false;
      row.setExpanded(!row._expanded);
      return true;
    },
    changed: (row) => { renderCache.dirty(row); topologyChanged(); },
  });
  if (patched) g.__tracelineTui?.requestRender();
  return patched;
}

// --- collapsed thinking previews (issue #14, pi-native rendering) ----------------------

function patchAssistantRowPrototype(proto: AssistantRowPrototypeLike): void {
  if (assistantPatchInstalled() || !proto || typeof proto.render !== "function") return;
  installAssistantCacheHook(proto, (row) => {
    try { installThinkingPreviews(row); } catch { /* keep Pi's native render */ }
  }, (row) => { renderCache.dirty(row); topologyChanged(); });
  proto.__tracelineAssistantPatchVersion = ASSISTANT_ROW_PATCH_VERSION;
  g.__tracelineAssistantPatchVersion = ASSISTANT_ROW_PATCH_VERSION;
}

function currentPatchInstalled(): boolean {
  return g.__tracelinePatchVersion === TOOL_ROW_PATCH_VERSION;
}

function patchToolRowPrototype(proto: TraceMousePrototype): void {
  if (currentPatchInstalled() || typeof proto.render !== "function" || typeof proto.handleMouse !== "function") return;
  installTraceMouse(proto, renderCache, {
    bulletColumn: TOOL_PREFIX_VISIBLE_WIDTH - TOOL_AFTER_BULLET.length - 1,
    isCompact: (row) => thinkingHidden() && row.expanded !== true,
    renderTrace(row, width) {
      const chat = g.__tracelineChat!;
      installContainerCacheHooks(renderCache, chat, topologyChanged, adoptNoticeRow);
      topology.prepare(chat);
      const key = `${width}:${objectCacheKey(chat)}:${objectCacheKey(currentTheme())}:${drillRenderKey(row)}:${revealRenderKey()}`;
      return renderCache.value(row, `layout:${key}`, () => {
        const lines = renderTraceRow(row, width);
        return { lines, plain: lines.map(stripAnsi), members: readRun(row)?.rows ?? repetitionRun(row)?.rows, ledger: ledgerView(row) };
      });
    },
    decorateNative: (row, lines) => drillDecorateNativeRow(
      currentTheme(), row, terminalSafeLines(lines), ink(currentTheme(), statusTone(row), TOOL_BULLET),
    ),
    viewChanged: (rows) => rows.forEach((row) => renderCache.dirty(row)),
  }, topologyChanged);

  g.__tracelinePatchVersion = TOOL_ROW_PATCH_VERSION;
}

function assistantPatchInstalled(): boolean {
  return g.__tracelineAssistantPatchVersion === ASSISTANT_ROW_PATCH_VERSION;
}

function tryPatch(): boolean {
  if (!g.__tracelineTui) return false;
  const toolWasPatched = currentPatchInstalled();
  const assistantWasPatched = assistantPatchInstalled();
  let containerWasPatched = false;
  let noticeWasPatched = false;
  try {
    const sibs = chatChildren();
    if (!Array.isArray(sibs)) return false;
    // Both patches skip a prototype already patched.
    const row = sibs.find(isToolRow);
    if (row) patchToolRowPrototype(Object.getPrototypeOf(row));
    const assistant = sibs.find(isAssistantRow);
    if (assistant) patchAssistantRowPrototype(Object.getPrototypeOf(assistant));
    for (const row of sibs) {
      noticeWasPatched = adoptNoticeRow(row) || noticeWasPatched;
    }
    const chat = g.__tracelineChat;
    if (chat && !chat.__tracelineCachePatched) {
      installContainerCacheHooks(renderCache, chat, topologyChanged, adoptNoticeRow);
      containerWasPatched = true;
    }
  } catch {
    return false;
  }
  return containerWasPatched || noticeWasPatched || (!toolWasPatched && currentPatchInstalled()) ||
    (!assistantWasPatched && assistantPatchInstalled());
}

// Legacy test/dev access, not a public API. Entries only shrink (docs/testing.md).
export const internals = {
  // Legacy row-grammar fixtures.
  oneLine: (comp: ToolRowLike, width: number) => rowLines(comp, width)[0]!,
  renderTraceRow,
  patchToolRowPrototype,
  patchAssistantRowPrototype,
  isExpandedToolRow,
  statusTone,
  foldedReadLines,
  // repetition folding + preamble reclaim + thinking-label preview/dedupe (issue #14)
  readRun,
  // typed test/dev accessors for traceline's Pi seam globals
  setTracelineChat: (chat: ContainerLike | undefined) => { g.__tracelineChat = chat; },
  setTracelineThemeGetter: (getTheme: (() => Theme | undefined) | undefined) => { g.__tracelineGetTheme = getTheme; },
  uncachedRenderTraceRow: (row: ToolRowLike, width: number) =>
    renderCache.withoutCache(() => renderTraceRow(row, width)),
  renderCacheWorkCounts: (reset = false) => renderCache.workCounts(reset),
  resetRenderCache: () => renderCache.reset(),
};

export default function piTraceline(pi: ExtensionAPI) {
  const config: TracelineConfig = Object.assign({}, ...configPaths("pi-traceline", process.cwd()).map(
    (path) => readJsonConfig(path, parseTracelineConfig) ?? {},
  ));
  let patchTimer: ReturnType<typeof setTimeout> | undefined;
  const tuiOwner = createTracelineTuiOwner();
  let inputUnsubscribe: (() => void) | undefined;
  const schedulePatches = () => {
    if (!g.__tracelineTui || patchTimer) return;
    patchTimer = setTimeout(() => {
      patchTimer = undefined;
      if (tryPatch()) g.__tracelineTui?.requestRender();
    }, 0);
  };
  const clearPatchTimer = () => {
    if (patchTimer) clearTimeout(patchTimer);
    patchTimer = undefined;
  };
  // Drill mode (§9.13) lives in drill.ts / drill-pager.ts; this host hands it just the
  // render internals it needs. Entry points: a shortcut (alt+t by default, `drillKey`
  // in the family config to rebind) plus /drill for discoverability.
  const startDrill = (ctx: { ui: ExtensionUIContext; mode: string }) => {
    if (!tuiOwner.owns() || ctx.mode !== "tui") return; // only the session whose terminal is patched
    enterDrillMode({
      ui: ctx.ui,
      theme: currentTheme,
      chatChildren,
      requestRender: () => g.__tracelineTui?.requestRender(),
      traceLines: (comp, width) => {
        const read = readRun(comp);
        if (read?.index === 0) return foldedReadLines(read.rows, width);
        const repeated = repetitionRun(comp);
        return repeated?.index === 0 ? [foldedRepetitionLine(repeated.rows, width)] : rowLines(comp, width);
      },
      runRows: (comp) => {
        const read = readRun(comp);
        if (read?.index === 0) return read.rows;
        const repeated = repetitionRun(comp);
        return repeated?.index === 0 ? repeated.rows : undefined;
      },
      // Only one-line mode folds rows away; in native mode every row is its own target.
      hiddenByFold: (comp) =>
        thinkingHidden() && ((readRun(comp)?.index ?? 0) > 0 || (repetitionRun(comp)?.index ?? 0) > 0),
      statusTone,
      // The pager is the fidelity surface (§9.13): every call, unfolded.
      ledgerLines: (comp, width) => {
        const composed = composedFacts(comp);
        return composed && composed.calls.length > 0 ? ledgerLines(currentTheme(), comp, composed, width, live.thresholds(), false) : [];
      },
    });
  };
  // SAFETY: drillKey comes from user config; an unknown key id just never matches.
  pi.registerShortcut((config.drillKey ?? "alt+t") as KeyId, {
    description: "traceline: drill into tool rows (number, peek, pin)",
    handler: async (ctx) => startDrill(ctx),
  });
  pi.registerCommand("drill", {
    description: "traceline: number the visible tool rows; type one to peek",
    handler: async (_args, ctx) => startDrill(ctx),
  });
  pi.on("message_start", (event, ctx) => {
    if (tuiOwner.owns() && ctx.mode === "tui" && (event.message.role === "assistant" || event.message.role === "custom")) schedulePatches();
  });
  pi.on("message_update", (_event, ctx) => { if (tuiOwner.owns() && ctx.mode === "tui") schedulePatches(); });
  // Nested calls (§9.14) never get rows of their own; their live events are the only
  // source of a nested result's size, so capture what the row grammar needs and
  // re-render the parent row that owns them.
  const invalidateParent = (parentToolCallId: string) => {
    for (const row of chatChildren() ?? []) if (isToolRow(row) && row.toolCallId === parentToolCallId) renderCache.dirty(row);
    g.__tracelineTui?.requestRender();
  };
  pi.on("tool_execution_start", (event, ctx) => {
    if (!tuiOwner.owns() || ctx.mode !== "tui") return;
    if (!event.parentToolCallId) return schedulePatches();
    recordNestedStart(event.toolCallId, event.args);
    invalidateParent(event.parentToolCallId);
  });
  pi.on("tool_execution_end", (event, ctx) => {
    if (!tuiOwner.owns() || ctx.mode !== "tui" || !event.parentToolCallId) return;
    recordNestedEnd(event.toolCallId, event.result, event.isError);
    invalidateParent(event.parentToolCallId);
  });
  pi.on("session_tree", (_event, ctx) => { if (tuiOwner.owns() && ctx.mode === "tui") schedulePatches(); });
  pi.on("tool_call", (event, ctx) => {
    if (!tuiOwner.owns() || ctx.mode !== "tui" || event.toolName !== "write") return;
    try {
      captureWriteCallSnapshot(event.toolCallId, event.input, ctx.cwd);
      for (const row of chatChildren() ?? []) if (isToolRow(row) && row.toolCallId === event.toolCallId) renderCache.dirty(row);
    } catch {
      /* Traceline display work must never block write execution. */
    }
  });
  pi.on("session_start", (event, ctx) => {
    if (!tuiOwner.claim(ctx)) return;
    clearPatchTimer();
    clearWriteCallSnapshots();
    clearNestedCaptures();
    resetRevealedFolds();
    renderCache.reset();
    g.__tracelinePatchVersion = g.__tracelineAssistantPatchVersion = undefined; // rebind both adapters on reload
    g.__tracelineChat = g.__tracelineTui = undefined;
    live.configure(config);
    g.__tracelineGetTheme = () => ctx.ui.theme;
    captureTui(ctx.ui, "__pi_traceline_capture", (tui) => {
      g.__tracelineTui = tui;
      if (event.reason !== "reload" && config.startCompact !== false) startCompact(tui, pi); // §9.12
      patchPiRowClasses({ tool: patchToolRowPrototype, assistant: patchAssistantRowPrototype, notice: patchNoticePrototype });
      if (tryPatch()) tui.requestRender();
      else schedulePatches();
    });
    inputUnsubscribe?.();
    inputUnsubscribe = ctx.ui.onTerminalInput((data) => {
      // A foreign chord exits drill mode before the same input reaches Pi (§9.13).
      handleDrillTerminalInput(data);
      return handleThinkingToggleTerminalInput(data, ctx.ui, chatChildren, () => {
        const patched = tryPatch();
        const suppressed = suppressThinkingToggleStatus(chatChildren());
        if (patched || suppressed) g.__tracelineTui?.requestRender();
      });
    });
  });

  // Vocabulary layers (§9.10) and summaries (§9.15) start after the claim above; a new
  // vocabulary or a gist that arrives re-renders every row.
  const rerender = () => { renderCache.reset(); g.__tracelineTui?.requestRender(); };
  installVocabulary(pi, tuiOwner.owns, rerender);
  installSummaries(pi, tuiOwner.owns, rerender);
  pi.on("session_shutdown", () => {
    if (!tuiOwner.release()) return;
    inputUnsubscribe?.();
    inputUnsubscribe = undefined;
    clearPatchTimer();
    clearWriteCallSnapshots();
    resetRevealedFolds();
    exitDrillMode(); // restores the editor when shutdown interrupts drill mode
    g.__tracelineTui = undefined;
    g.__tracelineChat = undefined;
    g.__tracelineGetTheme = undefined;
  });
}
