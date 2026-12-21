// Session text reaches trace rows verbatim (design language §9): a saved path or command
// can carry escape sequences that retitle the window or clear the screen. Rows keep only
// colour and links, in the live transcript through Pi's real component, expanded or not.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { createReadToolDefinition, initTheme, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { ProcessTerminal, TuiMainScreen } from "@earendil-works/pi-tui";
import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import type { ToolRowLike } from "../../extensions/_lib/chat.ts";
import type { TraceMousePrototype } from "../../extensions/pi-traceline/click.ts";
import { internals as trace } from "../../extensions/pi-traceline/index.ts";
import { assistantBefore } from "../traceline/runtime-fixtures.ts";

initTheme(undefined, false);
// SAFETY: Pi's private row fields satisfy Traceline's structural adapter; this
// contract test exercises that seam through the SDK's real component and renderers.
trace.patchToolRowPrototype(ToolExecutionComponent.prototype as unknown as TraceMousePrototype);
afterEach(() => trace.setTracelineChat(undefined));

const ui = new TuiMainScreen(new ProcessTerminal());
const TITLE = "\x1b]0;retitled\x07";
// Anything but SGR colour and OSC 8 links, plus bare control characters (C0, DEL, C1).
const UNSAFE = /\x1b(?!\[[0-9;:]*m|\]8;)|[\x00-\x08\x0a-\x1a\x1c-\x1f\x7f-\x9f]/;

function row(expanded: boolean): string[] {
  const cwd = "/work/app";
  const args = { path: `notes${TITLE}.md` };
  const comp = new ToolExecutionComponent("read", "read-1", args, {}, createReadToolDefinition(cwd), ui, cwd);
  comp.setArgsComplete();
  comp.markExecutionStarted();
  comp.updateResult({ content: [{ type: "text", text: `first line\x9b2J\nsecond ${TITLE}line` }], details: undefined, isError: false });
  comp.setExpanded(expanded);
  trace.setTracelineChat({ children: [assistantBefore([comp as unknown as ToolRowLike], [], true), comp] });
  return comp.render(100);
}

test("a trace row drawn from session text carries no escape but colour and links", () => {
  const lines = row(false);
  assert.ok(lines.some((line) => stripAnsi(line).includes("read notes.md")), lines.map(stripAnsi).join("\n"));
  for (const line of lines) assert.doesNotMatch(line, UNSAFE, JSON.stringify(line));
});

test("an expanded row, drawn by Pi itself, carries none either", () => {
  const lines = row(true);
  assert.ok(lines.some((line) => stripAnsi(line).includes("second line")), lines.map(stripAnsi).join("\n"));
  for (const line of lines) assert.doesNotMatch(line, UNSAFE, JSON.stringify(line));
});
