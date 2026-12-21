// Result-size thresholds follow the family config convention (~/.pi/agent/pi-traceline.json):
// traceline hosted through Pi's SDK inks the size cells of Pi's real tool rows by them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { AssistantMessageComponent, ToolExecutionComponent, createReadTool, initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";

import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import piTraceline from "../../extensions/pi-traceline/index.ts";
import { hostExtension, IsolatedProject, RecordedUi } from "../harness/extension-host.ts";
import { mouseViewport } from "../fixtures/mouse-viewport.ts";
import { assistantMessage } from "../helpers.ts";

initTheme(undefined, false);
const piRoot = resolve(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "..");
// SAFETY: Pi does not export its live theme at the package root.
const { theme } = await import(pathToFileURL(join(piRoot, "dist/modes/interactive/theme/theme.js")).href) as { theme: Theme };

// The size cell of a finished read returning CHARS characters, as Pi's transcript paints it.
async function sizeCell(chars: number, config?: { sizeWarningChars: number; sizeErrorChars: number }): Promise<string> {
  const project = new IsolatedProject();
  const { view } = mouseViewport();
  try {
    if (config) project.writeUserConfig("pi-traceline", config);
    const chat = new Container();
    const assistant = new AssistantMessageComponent(assistantMessage([{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "/notes.md" } }]), true);
    const row = new ToolExecutionComponent("read", "call-1", { path: "/notes.md" }, {}, createReadTool(project.dir), view, project.dir);
    row.updateResult({ content: [{ type: "text", text: "x".repeat(chars) }], isError: false });
    chat.addChild(assistant);
    chat.addChild(row);
    view.addChild(chat);
    const hosted = await hostExtension(piTraceline, { project, ui: new RecordedUi(theme, view), noTools: "builtin" });
    try {
      const line = chat.render(80).find((rendered) => stripAnsi(rendered).includes("read /notes.md"));
      assert.ok(line, "the read row renders as a trace row");
      return line;
    } finally {
      await hosted.dispose();
    }
  } finally {
    view.stop();
    project.dispose();
  }
}

const inked = (tone: "dim" | "warning" | "error", text: string) => {
  const painted = theme.fg(tone, text);
  return painted.slice(0, painted.indexOf(text) + text.length);
};

test("configured size thresholds tint a row's size cell; without them the defaults apply", async () => {
  const thresholds = { sizeWarningChars: 100, sizeErrorChars: 1_000 };
  assert.ok((await sizeCell(500, thresholds)).includes(inked("warning", "0.5k ch")));
  assert.ok((await sizeCell(2_000, thresholds)).includes(inked("error", "2.0k ch")));
  assert.ok((await sizeCell(500)).includes(inked("dim", "0.5k ch")));
});
