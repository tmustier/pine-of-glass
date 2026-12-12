import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, isKeyRepeat, matchesKey } from "@earendil-works/pi-tui";
import { findContainerBy, isNoticeRow, isToolRow } from "../_lib/chat.ts";
import { isThinkingToggleStatus, suppressThinkingToggleStatus } from "./status-line.ts";

// Ctrl+T is decisive over z1 (design language §9.12): Ctrl+O, a click or a drill pin
// leaves rows expanded, and they would stay pinned to z1 after reasoning hides again.
// Collapse them before the key reaches Pi's native reasoning handler. Release/repeat
// events are consumed so one physical press produces one transition under the Kitty
// keyboard protocol.
export function handleThinkingToggleTerminalInput(
  data: string,
  ui: Pick<ExtensionUIContext, "getToolsExpanded" | "setToolsExpanded">,
  chatChildren: () => readonly unknown[] | undefined,
  afterToggle?: () => void,
): { consume: true } | undefined {
  if (!matchesKey(data, "ctrl+t")) return undefined;
  if (isKeyRelease(data) || isKeyRepeat(data)) return { consume: true };
  if (ui.getToolsExpanded()) ui.setToolsExpanded(false);
  for (const row of chatChildren() ?? []) {
    if (isToolRow(row) && row.expanded) row.setExpanded(false);
    else if (isNoticeRow(row) && row._expanded) row.setExpanded(false);
  }
  queueMicrotask(() => afterToggle?.());
  return undefined;
}

// Pi has no extension API for reasoning visibility. Its editor, and any custom editor it
// copied its app handlers onto, keeps the handler for the thinking-toggle key in an
// `actionHandlers` map.
function findThinkingToggle(node: unknown): (() => void) | undefined {
  if (!node || typeof node !== "object") return undefined;
  if ("actionHandlers" in node && node.actionHandlers instanceof Map) {
    const handler: unknown = node.actionHandlers.get("app.thinking.toggle");
    return typeof handler === "function" ? () => { handler(); } : undefined;
  }
  if (!("children" in node) || !Array.isArray(node.children)) return undefined;
  for (const child of node.children) {
    const toggle = findThinkingToggle(child);
    if (toggle) return toggle;
  }
  return undefined;
}

/**
 * Start a session on the trace (design language §9.12): when reasoning is visible, run
 * Pi's own toggle, so the state, the saved setting and the rows match a Ctrl+T press.
 */
export function startCompact(tui: unknown, pi: Pick<ExtensionAPI, "getSettings">): void {
  // The package supports Pi 0.86; `getSettings` arrived in 1.0. An older Pi keeps its saved view.
  if (typeof pi.getSettings !== "function" || pi.getSettings().hideThinkingBlock) return;
  const toggle = findThinkingToggle(tui);
  if (!toggle) return;
  toggle();
  // The chat can be empty here, so find it by the caption the toggle just appended.
  suppressThinkingToggleStatus(findContainerBy(tui, (children) => isThinkingToggleStatus(children.at(-1)))?.children);
}
