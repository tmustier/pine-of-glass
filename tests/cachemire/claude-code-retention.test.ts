import { mock, test } from "node:test";
import assert from "node:assert/strict";
import type { AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

import piCachemire from "../../extensions/pi-cachemire/index.ts";
import { hostExtension, IsolatedProject } from "../harness/extension-host.ts";

// Upstream pi-claude-code hands the request to the Claude Code CLI, so before_provider_request
// never fires; only context and message_end reach Cachemire. The fork Vibes installs gives Pi
// the request it sends to Anthropic, as Pi's own providers do.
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

/** A request as the pi-claude-code fork hands it to Pi: Anthropic's wire, 1-hour markers. */
function claudeCodeRequest(history: Array<{ role: string; content: unknown[] }>, ttl: "1h" | "5m" = "1h") {
  const marker = { type: "ephemeral", ...(ttl === "1h" ? { ttl } : {}) };
  const messages = structuredClone(history);
  const last = messages.at(-1)!.content;
  last[last.length - 1] = { ...(last.at(-1) as object), cache_control: marker };
  return {
    model: "claude-opus-5-5",
    system: [{ type: "text", text: "fixture", cache_control: marker }],
    tools: [{ name: "mcp__pi__read", input_schema: { type: "object" }, cache_control: marker }],
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
    messages,
  };
}

test("a Claude Code request that reaches Pi names a restart that dropped its thinking, before the reply", async () => {
  // Two replies in the same millisecond cannot be told apart, and a test can produce them.
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  const project = new IsolatedProject();
  const host = await hostExtension(piCachemire, { project, model });
  const runner = host.session.extensionRunner;
  const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] as unknown[] });
  const reply = { role: "assistant", content: [{ type: "thinking", thinking: "plan", signature: "sig" }, { type: "text", text: "answer" }] };
  const send = async (request: unknown, message: AssistantMessage) => {
    await runner.emitContext([]);
    await runner.emitBeforeProviderRequest(request);
    mock.timers.tick(1_000);
    await runner.emitMessageEnd({ type: "message_end", message: { ...message, timestamp: Date.now() } });
    mock.timers.tick(1_000);
  };
  try {
    await send(claudeCodeRequest([user("one")]), billed(0, 0, 100_000));
    // The next turn from the running process: history only grows, and the cache holds.
    await send(claudeCodeRequest([user("one"), reply, user("two")]), billed(0, 100_002, 500));
    assert.deepEqual(host.ui.notifications, []);

    // A restarted process replays the history without the reply's thinking.
    const replayed = { role: "assistant", content: [{ type: "text", text: "answer" }] };
    await runner.emitContext([]);
    await runner.emitBeforeProviderRequest(claudeCodeRequest([user("one"), replayed, user("two"), replayed, user("three")]));
    assert.equal(host.ui.notifications.length, 1);
    assert.match(host.ui.notifications[0]!, /cache breaking .* cause: history rewritten at message 2 of 3/);
  } finally {
    mock.timers.reset();
    await host.dispose();
    project.dispose();
  }
});

test("a note Claude Code moves to the end of each request is not a history rewrite", async () => {
  const project = new IsolatedProject();
  const host = await hostExtension(piCachemire, { project, model });
  const runner = host.session.extensionRunner;
  const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] as unknown[] });
  const reply = { role: "assistant", content: [{ type: "text", text: "answer" }] };
  const date = { role: "system", content: [{ type: "text", text: "Today's date is 2026-12-26." }] };
  try {
    // The note follows the last cache marker, so it was never part of the cached prefix.
    const first = claudeCodeRequest([user("one")]);
    first.messages.push(date);
    await runner.emitContext([]);
    await runner.emitBeforeProviderRequest(first);
    await runner.emitMessageEnd({ type: "message_end", message: billed(Date.now(), 0, 100_000) });

    const second = claudeCodeRequest([user("one"), reply, user("two")]);
    second.messages.push(date);
    await runner.emitContext([]);
    await runner.emitBeforeProviderRequest(second);
    assert.deepEqual(host.ui.notifications, []);
  } finally {
    await host.dispose();
    project.dispose();
  }
});

test("a Claude Code request's own markers set the clock, whatever the model declares", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  const project = new IsolatedProject();
  const host = await hostExtension(piCachemire, { project, model });
  const runner = host.session.extensionRunner;
  const clock = () => host.ui.widgetLines("pi-cachemire")?.join("\n") ?? "";
  try {
    // 5-minute markers on a model that declares nothing, which alone would mean 1 hour.
    await runner.emitContext([]);
    await runner.emitBeforeProviderRequest(claudeCodeRequest([{ role: "user", content: [{ type: "text", text: "one" }] }], "5m"));
    await runner.emitMessageEnd({ type: "message_end", message: billed(Date.now(), 0, 100_000) });
    mock.timers.tick(5 * 60_000 + 5_000);
    assert.match(clock(), /cache expires in 5s/);
  } finally {
    mock.timers.reset();
    await host.dispose();
    project.dispose();
  }
});
