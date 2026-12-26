import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";

import { sideRecords, syncSideEntries, type SideSyncState } from "../../extensions/pi-cachemire/side.ts";
import type { CacheWindow } from "../../extensions/pi-cachemire/types.ts";
import { ANTHROPIC, billed, finish, hostCachemire, payload, request } from "./event-fixtures.ts";

// Extensions call the model beside the agent loop: a session name, a reply to a message typed
// mid-run, a background check. Pi's request hooks never see those calls, but each is saved in
// the session as a usage entry. Cachemire reads them there.

const usage = (input: number, cacheRead: number, cacheWrite = 0, total = 0.3) => ({
  input, cacheRead, cacheWrite, output: 10, totalTokens: input + cacheRead + cacheWrite + 10,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total },
});

test("a side request that pays full price for the prefix the agent had cached is reported once, by name", async () => {
  const host = await hostCachemire();
  const manager = host.session.sessionManager;
  const settled = () => host.session.extensionRunner.emit({ type: "agent_settled", aborted: false });
  try {
    await request(host, payload(["one"]));
    await finish(host, billed(ANTHROPIC, 2, 0, 100_000));

    // The same conversation plus a question, with nothing read back.
    manager.appendUsage("session_name", ANTHROPIC.provider, ANTHROPIC.id, usage(2, 0, 100_400, 1.88));
    await settled();
    assert.equal(host.ui.notifications.length, 1);
    assert.match(
      host.ui.notifications[0]!,
      /side cache broke \u00b7 session_name \u00b7 read 0\.0k of 100\.0k the agent cached \d+s earlier \u00b7 re-wrote 100\.4k \u00b7 \$1\.88$/,
    );
    // Reading the same entries again announces nothing.
    await settled();
    assert.equal(host.ui.notifications.length, 1);

    // One that read the prefix, and a small unrelated call that read nothing, are both fine.
    manager.appendUsage("aside_reply", ANTHROPIC.provider, ANTHROPIC.id, usage(400, 100_002, 0, 0.15));
    manager.appendUsage("composer_prediction", ANTHROPIC.provider, ANTHROPIC.id, usage(900, 0, 0, 0.01));
    await settled();
    assert.equal(host.ui.notifications.length, 1);

    // A second loss carries the running total.
    manager.appendUsage("session_name", ANTHROPIC.provider, ANTHROPIC.id, usage(2, 60_000, 40_400, 0.8));
    await settled();
    assert.match(
      host.ui.notifications[1]!,
      /side cache partial \u00b7 session_name \u00b7 read 60\.0k of 100\.0k the agent cached \d+s earlier \u00b7 re-wrote 40\.4k \u00b7 \$0\.80 \u00b7 2 side breaks this session \(\$2\.68\)$/,
    );

    await host.session.prompt("/cache");
    const ledger = host.ui.notifications.at(-1)!;
    assert.match(ledger, /side requests \u00b7 beside the agent loop/);
    assert.match(ledger, /session_name\s+claude-opus-4-8\s+2\s+60\.0k\s+140\.8k\s+\$2\.68\s+\S 2 of 2 lost 140\.0k/);
    assert.match(ledger, /aside_reply\s+claude-opus-4-8\s+1\s+100\.0k\s+0\.4k\s+\$0\.15\s+\S kept/);
    assert.match(ledger, /composer_prediction\s+claude-opus-4-8\s+1\s+0\.0k\s+0\.9k\s+\$0\.010?\s+\S kept/);
  } finally {
    await host.dispose();
  }
});

// The rule itself, over saved entries.
const HOUR: CacheWindow = { kind: "contract", ttlMs: 3_600_000, source: "observed" };
const at = (seconds: number) => new Date(Date.UTC(2026, 11, 26, 0, 0, seconds)).toISOString();
let nextId = 0;
const stamp = (seconds: number) => ({ id: `e${nextId++}`, parentId: null, timestamp: at(seconds) });
const agentCall = (seconds: number, model: string, prompt: number): SessionEntry => ({
  ...stamp(seconds),
  type: "message",
  message: { role: "assistant", content: [], provider: "anthropic", model, api: "anthropic-messages", stopReason: "stop", timestamp: Date.parse(at(seconds)), usage: usage(2, prompt - 2) },
});
const side = (seconds: number, kind: string, model: string, read: number, wrote: number): SessionEntry =>
  ({ ...stamp(seconds), type: "usage", kind, provider: "anthropic", model, usage: usage(2, read, wrote) });
const options = {
  windowFor: () => HOUR,
  materialFor: () => ({ tokens: 20_000, usd: 0.05, rates: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 10 } }),
};
const verdicts = (entries: SessionEntry[]) => sideRecords(entries, options).map((record) =>
  record.lost ? `${record.kind}: ${record.lost.kind}, lost ${record.lost.tokens} of ${record.expectedRead}` : `${record.kind}: ${record.expectedRead ?? "not judged"}`);

test("a side request is judged only against a prefix it could have read", () => {
  assert.deepEqual(verdicts([
    // Nothing cached yet.
    side(0, "early", "opus", 0, 50_000),
    agentCall(10, "opus", 200_000),
    // Another model has its own cache, which this session never wrote.
    side(11, "other_model", "haiku", 0, 200_000),
    // The agent's model, 5 s after it cached 200k.
    side(15, "full_miss", "opus", 0, 200_500),
    side(16, "read_it", "opus", 200_000, 500),
    // Most of it read, but 30k re-written.
    side(17, "shortfall", "opus", 170_000, 30_500),
    // 6k unread costs $0.057 over a read: material in dollars.
    side(18, "small_loss", "opus", 194_000, 6_500),
    side(19, "smaller_loss", "opus", 196_000, 4_500),
    // A request shorter than the prefix cannot have carried all of it.
    side(20, "short", "opus", 0, 30_000),
    side(21, "tiny", "opus", 0, 900),
    // Pi's own cache refresh is the agent's call, and moves the prefix.
    side(30, "cache_warm", "opus", 210_000, 0),
    side(31, "after_warm", "opus", 0, 220_000),
    // After the TTL nothing is promised.
    side(30 + 3_601, "after_ttl", "opus", 0, 220_000),
    agentCall(4_000, "opus", 300_000),
    // The agent's next request starts from the summary, which no one has sent yet.
    { ...stamp(4_001), type: "compaction", summary: "s", firstKeptEntryId: "e0", tokensBefore: 300_000 },
    side(4_002, "after_compaction", "opus", 0, 40_000),
  ]), [
    "early: not judged",
    "other_model: not judged",
    "full_miss: miss, lost 200000 of 200000",
    "read_it: 200000",
    "shortfall: partial, lost 30000 of 200000",
    "small_loss: partial, lost 6000 of 200000",
    "smaller_loss: 200000",
    "short: miss, lost 30002 of 30002",
    "tiny: 902",
    "after_warm: miss, lost 210002 of 210002",
    "after_ttl: not judged",
    "after_compaction: not judged",
  ]);
});

test("losses saved before a restart, or on a branch navigated to, are not announced again", () => {
  const saved = [agentCall(10, "opus", 200_000), side(15, "check", "opus", 0, 200_500)];
  const manager = { getBranch: () => branch } as Parameters<typeof syncSideEntries>[1];
  let branch = saved;
  // A session start reads what is saved and marks it seen.
  const state: SideSyncState = { sides: sideRecords(saved, options), seenSideEntryIds: new Set(saved.map((e) => e.id)) };
  assert.deepEqual(syncSideEntries(state, manager, options), []);

  const fresh = side(20, "check", "opus", 0, 200_500);
  branch = [...saved, fresh];
  assert.deepEqual(syncSideEntries(state, manager, options).map((record) => record.entryId), [fresh.id]);
  assert.deepEqual(syncSideEntries(state, manager, options), []);

  // Back on the earlier branch: the ledger follows, and nothing is new.
  branch = saved;
  assert.deepEqual(syncSideEntries(state, manager, options), []);
  assert.equal(state.sides.length, 1);
  branch = [...saved, fresh];
  assert.deepEqual(syncSideEntries(state, manager, options), []);
  assert.equal(state.sides.length, 2);
});
