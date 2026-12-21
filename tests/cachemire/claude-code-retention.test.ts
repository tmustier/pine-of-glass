import { mock, test } from "node:test";
import assert from "node:assert/strict";
import type { AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import piCachemire from "../../extensions/pi-cachemire/index.ts";
import { hostExtension, IsolatedProject } from "../harness/extension-host.ts";

// pi-claude-code hands the request to the Claude Code CLI, so before_provider_request never
// fires; only context and message_end reach Cachemire.
const model: Model<"claude-code-stream-json"> = {
  id: "claude-opus-5-5", name: "Claude Opus", api: "claude-code-stream-json", provider: "claude-code",
  baseUrl: "https://api.anthropic.com", reasoning: true, input: ["text"],
  cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 10 },
  contextWindow: 400_000, maxTokens: 64_000,
};

function billed(timestamp: number, cacheRead: number, cacheWrite: number): AssistantMessage {
  return {
    role: "assistant", content: [{ type: "text", text: "answer" }],
    provider: model.provider, model: model.id, api: model.api, stopReason: "stop", timestamp,
    usage: {
      input: 2, cacheRead, cacheWrite, output: 10, totalTokens: 12 + cacheRead + cacheWrite,
      cost: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0 },
    },
  };
}

test("Claude Code calls without a request hook run a 1-hour clock from the message start", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  const project = new IsolatedProject();
  const host = await hostExtension(piCachemire, { project, model });
  const runner = host.session.extensionRunner;
  const clock = () => host.ui.widgetLines("pi-cachemire")?.join("\n") ?? "";
  try {
    await runner.emitContext([]);
    const startedAt = Date.now();
    // The reply takes 2 minutes; the entry was written when it started.
    mock.timers.tick(2 * 60_000);
    await runner.emitMessageEnd({ type: "message_end", message: billed(startedAt, 0, 100_000) });

    // 60m10s after the start: still warm, about to expire.
    mock.timers.tick(60 * 60_000 + 5_000 - 2 * 60_000);
    assert.match(clock(), /cache expires in 5s/);
    mock.timers.tick(6_000);
    assert.match(clock(), /cache stale · TTL expired/);
  } finally {
    mock.timers.reset();
    await host.dispose();
    project.dispose();
  }
});

test("a Claude Code model that declares a 5-minute prompt cache runs a 5-minute clock", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  const project = new IsolatedProject();
  // A models.json override or a provider fork can shorten the lifetime Claude Code sends.
  const provider: ExtensionFactory = (pi) => {
    pi.registerProvider("claude-code", {
      baseUrl: "process://claude-code", apiKey: "fixture-never-sent", api: "claude-code-stream-json",
      models: [{ id: model.id, name: model.name, reasoning: true, input: ["text"], cost: model.cost,
        contextWindow: model.contextWindow, maxTokens: model.maxTokens, promptCache: { short: 300, long: 3600 } }],
    });
  };
  const host = await hostExtension([provider, piCachemire], { project });
  const runner = host.session.extensionRunner;
  const clock = () => host.ui.widgetLines("pi-cachemire")?.join("\n") ?? "";
  try {
    await host.session.setModel(host.session.modelRuntime.getModel("claude-code", model.id)!);
    await runner.emitContext([]);
    const startedAt = Date.now();
    await runner.emitMessageEnd({ type: "message_end", message: billed(startedAt, 0, 100_000) });

    mock.timers.tick(5 * 60_000 + 5_000);
    assert.match(clock(), /cache expires in 5s/);
    mock.timers.tick(6_000);
    assert.match(clock(), /cache stale · TTL expired/);
  } finally {
    mock.timers.reset();
    await host.dispose();
    project.dispose();
  }
});
