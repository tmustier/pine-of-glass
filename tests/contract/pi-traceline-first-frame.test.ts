// Pi announces session_start before it draws a resumed transcript, so no row exists when
// Traceline starts. Its first frame must already be the trace: a row Pi adds after the
// session starts renders as a trace row on its first render, with no timer or later
// redraw in between.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AssistantMessageComponent, ToolExecutionComponent, createReadTool, initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import traceline from "../../extensions/pi-traceline/index.ts";
import { hostExtension, IsolatedProject, RecordedUi } from "../harness/extension-host.ts";
import { mouseViewport } from "../fixtures/mouse-viewport.ts";
import { assistantMessage } from "../helpers.ts";

initTheme(undefined, false);
const piRoot = resolve(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "..");
// SAFETY: Pi does not export its live theme at the package root.
const { theme } = await import(pathToFileURL(join(piRoot, "dist/modes/interactive/theme/theme.js")).href) as { theme: Theme };

const { view } = mouseViewport();
const chat = new Container();
view.addChild(chat);
const project = new IsolatedProject();
const hosted = await hostExtension(traceline, { project, ui: new RecordedUi(theme, view), noTools: "builtin" });
after(async () => {
  try { await hosted.dispose(); }
  finally { view.stop(); project.dispose(); }
});

test("rows Pi adds after session_start render as the trace on their first render", () => {
  const path = join(project.dir, "alpha.txt");
  const assistant = new AssistantMessageComponent(
    assistantMessage([{ type: "toolCall", id: "call-alpha", name: "read", arguments: { path } }]), true,
  );
  const row = new ToolExecutionComponent("read", "call-alpha", { path }, {}, createReadTool(project.dir), view, project.dir);
  row.updateResult({ content: [{ type: "text", text: "x".repeat(2_000) }], isError: false });
  chat.addChild(assistant);
  chat.addChild(row);
  const lines = chat.render(80).map(stripAnsi);
  assert.ok(lines.some((line) => /^  ▏ › read \S*alpha\.txt\s+2\.0k ch$/.test(line)), lines.join("\n"));
});
