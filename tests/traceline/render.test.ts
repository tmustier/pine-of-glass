// The public renderer (extensions/pi-traceline/render.ts): a saved session's tool calls drawn as
// trace rows outside Pi's transcript, through Pi's own built-in call renderers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import { renderTraceRows, type TraceCall } from "../../extensions/pi-traceline/render.ts";

// Pi's built-in call renderers ink with Pi's global theme, as they do inside Pi.
initTheme("dark", false);
// SAFETY: a stand-in for Pi's theme carrying the members trace rows and Pi's call renderers ink with.
const theme = {
  fg: (_color: string, value: string) => `\x1b[38;5;250m${value}\x1b[39m`,
  bg: (_color: string, value: string) => value,
  bold: (value: string) => `\x1b[1m${value}\x1b[22m`,
  italic: (value: string) => value,
  underline: (value: string) => value,
  inverse: (value: string) => value,
  strikethrough: (value: string) => value,
} as unknown as Theme;
const options = { theme, cwd: "/work/app" };
const text = (body: string) => ({ content: [{ type: "text", text: body }], isError: false });
const plain = (rows: string[][]) => rows.map((lines) => lines.map((line) => stripAnsi(line).trimEnd()));

test("saved calls draw as one trace row each, with the native invocation and result size", () => {
  const calls: TraceCall[] = [
    { id: "1", name: "bash", args: { command: "git status --short" }, result: text("M src/a.ts\n".repeat(40)) },
    { id: "2", name: "edit", args: { path: "/work/app/src/a.ts", edits: [{ oldText: "a", newText: "b" }] }, result: text("Edited") },
  ];
  const rows = plain(renderTraceRows(calls, 80, options));
  assert.equal(rows.length, 2);
  assert.match(rows[0]![0]!, /^ {2}▏ › \$ git status --short +0\.4k ch$/);
  assert.match(rows[1]![0]!, /^ {2}▏ › edit .*a\.ts/);
});

test("a run of reads of one file folds into one row", () => {
  const read = (id: string, offset: number): TraceCall => ({
    id, name: "read", args: { path: "/work/app/notes.md", offset, limit: 100 }, result: text("line\n".repeat(100)),
  });
  const rows = plain(renderTraceRows([read("1", 1), read("2", 101)], 80, options));
  assert.equal(rows.length, 1);
  assert.match(rows[0]![0]!, /notes\.md:1-100,101-200 +2 calls/);
});

test("a long compound command wraps by default and stays on one line when asked", () => {
  const command = Array.from({ length: 6 }, (_, i) => `npm run task-number-${i} --workspace packages/p${i}`).join(" && ");
  const calls: TraceCall[] = [{ id: "1", name: "bash", args: { command }, result: text("ok") }];
  const wrapped = renderTraceRows(calls, 60, options);
  const single = renderTraceRows(calls, 60, { ...options, wrap: false });
  assert.ok(wrapped[0]!.length > 1);
  assert.equal(single[0]!.length, 1);
  assert.ok(visibleWidth(single[0]![0]!) <= 60);
  assert.equal(stripAnsi(single[0]![0]!).match(/npm/g)?.length, 6, "every command keeps its head");
});

test("a failed call says so, and a call without a result reads as unfinished", () => {
  const failed = renderTraceRows([{ id: "1", name: "bash", args: { command: "npm test" }, result: { content: [{ type: "text", text: "boom" }], isError: true } }], 80, options);
  const open = renderTraceRows([{ id: "2", name: "bash", args: { command: "npm test" } }], 80, options);
  assert.notEqual(failed[0]![0], open[0]![0]);
  assert.match(stripAnsi(open[0]![0]!), /\$ npm test/);
});

test("a tool without a renderer still names its call, and a caller can supply one", () => {
  const call: TraceCall = { id: "1", name: "lookup", args: { query: "weather in Paris" }, result: text("Sunny") };
  assert.match(plain(renderTraceRows([call], 80, options))[0]![0]!, /lookup/);
  const renderers = () => ({ renderCall: () => ({ render: () => ["lookup weather in Paris"], invalidate() {} }) });
  assert.match(plain(renderTraceRows([call], 80, { ...options, renderers }))[0]![0]!, /lookup weather in Paris/);
});

test("rendering leaves the live transcript's chat and theme in place", () => {
  type Seams = { __tracelineChat?: unknown; __tracelineGetTheme?: unknown };
  // SAFETY: reads traceline's own process-wide seams, which render.ts must hand back untouched.
  const seams = globalThis as Seams;
  const chat = { children: [] };
  const getTheme = () => theme;
  seams.__tracelineChat = chat;
  seams.__tracelineGetTheme = getTheme;
  try {
    renderTraceRows([{ id: "1", name: "bash", args: { command: "ls" }, result: text("a") }], 80, options);
    assert.equal(seams.__tracelineChat, chat);
    assert.equal(seams.__tracelineGetTheme, getTheme);
  } finally {
    delete seams.__tracelineChat;
    delete seams.__tracelineGetTheme;
  }
});

test("a script's ledger of calls stays folded under its row", () => {
  // A codemode result as Pi 1.10 saves it.
  const calls = Array.from({ length: 3 }, (_, i) => ({
    id: `1/${i}`, name: "mcp__ui_harness__browser_js", args: JSON.stringify({ target: `tab-${i}` }), status: "ok", durationMs: 5,
  }));
  const call: TraceCall = {
    id: "1", name: "codemode", args: { code: "await tools.browser_js()" },
    result: { content: [{ type: "text", text: "done" }], details: { calls } },
  };
  const rows = plain(renderTraceRows([call], 80, options));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.length, 1);
  assert.match(rows[0]![0]!, /codemode 3 calls/);
});

test("rows drawn from session text carry no escape but colour and links", () => {
  const title = "\x1b]0;retitled\x07";
  const calls: TraceCall[] = [
    { id: "1", name: "read", args: { path: `/work/app/notes${title}.md` }, result: text("x") },
    { id: "2", name: "bash", args: { command: `echo \x9b2J hi ${title}\x07` }, result: text(`out${title}`) },
    { id: "3", name: "custom_tool", args: { query: `q${title}` }, result: text("ok") },
  ];
  const rows = renderTraceRows(calls, 100, options).flat();
  assert.match(rows.map(stripAnsi).join("\n"), /read \S*notes\.md\n.*echo 2J hi/);
  for (const line of rows) assert.doesNotMatch(line, /\x1b(?!\[[0-9;:]*m|\]8;)|[\x00-\x1a\x1c-\x1f\x7f-\x9f]/, JSON.stringify(line));
});
