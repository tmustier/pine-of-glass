// Traceline starts a session on the trace by running the handler Pi binds to its
// thinking-toggle key (design language §9.12). This pins that seam against the
// installed Pi: the handler is reachable from the TUI tree through the editor's
// action map, it hides reasoning, persists the setting and leaves no caption.
import { test } from "node:test";
import assert from "node:assert/strict";
import { InteractiveMode, SettingsManager, initTheme } from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import { startCompact } from "../../extensions/pi-traceline/thinking-toggle.ts";

initTheme(undefined, false);

// SAFETY: these private Pi methods own the native toggle. Calling them here catches
// drift through behaviour, not source-text matching.
const native = InteractiveMode.prototype as unknown as {
  toggleThinkingBlockVisibility: (this: unknown) => void;
  updateThinkingBlockVisibility: (this: unknown) => void;
  showStatus: (this: unknown, message: string) => void;
};

/** The parts of Pi's TUI tree the toggle touches: a chat container and an editor
 * whose action map holds the handler, as `setupKeyHandlers` registers it. */
function tui(hideThinkingBlock: boolean) {
  const chatContainer = new Container();
  const settingsManager = SettingsManager.inMemory({ hideThinkingBlock });
  const mode = {
    chatContainer,
    hideThinkingBlock,
    settingsManager,
    ui: { requestRender() {} },
    updateThinkingBlockVisibility: native.updateThinkingBlockVisibility,
    showStatus: native.showStatus,
  };
  const editor = Object.assign(new Container(), {
    actionHandlers: new Map([["app.thinking.toggle", () => native.toggleThinkingBlockVisibility.call(mode)]]),
  });
  const editorContainer = new Container();
  editorContainer.addChild(editor);
  const root = new Container();
  root.addChild(chatContainer);
  root.addChild(editorContainer);
  startCompact(root, { getSettings: () => ({ hideThinkingBlock: settingsManager.getHideThinkingBlock() }) });
  return { mode, settingsManager, chatContainer };
}

test("a session that starts with reasoning visible switches to the trace", () => {
  const { mode, settingsManager, chatContainer } = tui(false);
  assert.equal(mode.hideThinkingBlock, true, "Pi's live view state must hide reasoning");
  assert.equal(settingsManager.getHideThinkingBlock(), true, "the setting must persist like a Ctrl+T press");
  assert.deepEqual(chatContainer.children, [], "the toggle caption must not open an empty chat");
});

test("a session that already hides reasoning is left alone", () => {
  const { mode, chatContainer } = tui(true);
  assert.equal(mode.hideThinkingBlock, true);
  assert.deepEqual(chatContainer.children, []);
});
