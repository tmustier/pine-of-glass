import { test } from "node:test";
import assert from "node:assert/strict";

import { classifyCall } from "../../extensions/pi-cachemire/classify.ts";
import { ANTHROPIC, billed, finish, hostCachemire, payload, request } from "./event-fixtures.ts";

// A long conversation can read 80% of what the last call cached and still re-write tens of
// thousands of tokens. The share of the prompt read cannot call that a hit.

test("a long prompt that reads most of its cache but loses a material amount is a break", async () => {
  const host = await hostCachemire();
  try {
    await request(host, payload(["one"]));
    await finish(host, billed(ANTHROPIC, 2, 0, 300_000));
    // 250k of the 300k came back: 83% read, 50k re-written.
    await request(host, payload(["one", "two"]));
    await finish(host, billed(ANTHROPIC, 2, 250_000, 50_500));
    assert.equal(host.ui.notifications.length, 1);
    assert.match(
      host.ui.notifications[0]!,
      /cache partial \u00b7 read 250\.0k of 300\.0k expected \u00b7 re-wrote 50\.5k \(17% of prompt\) \u00b7 cause: unknown/,
    );

    // A full read of the same size stays quiet.
    await request(host, payload(["one", "two", "three"]));
    await finish(host, billed(ANTHROPIC, 2, 300_502, 500));
    assert.equal(host.ui.notifications.length, 1);

    await host.session.prompt("/cache");
    assert.match(host.ui.notifications.at(-1)!, /\s2\s+.*partial/);
    assert.match(host.ui.notifications.at(-1)!, /\s3\s+.*\u25cf hit/);
  } finally {
    await host.dispose();
  }
});

test("the loss is judged in tokens or in dollars, never by the share once it is material", () => {
  const usage = (cacheRead: number) => ({ input: 2, output: 10, cacheRead, cacheWrite: 300_000 - cacheRead });
  const rates = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 10 };
  const material = { tokens: 20_000, usd: 0.05, rates };
  const kind = (cacheRead: number, extra = {}) =>
    classifyCall({ isFirst: false, usage: usage(cacheRead), expectedRead: 300_000, material, ...extra }).kind;

  // Nothing lost, and a loss under both thresholds (5k tokens, $0.0475 over a read).
  assert.equal(kind(300_000), "hit");
  assert.equal(kind(295_000), "hit");
  // $0.057 lost: material in dollars though under the token threshold.
  assert.equal(kind(294_000), "partial");
  // 20k tokens lost: material in tokens.
  assert.equal(kind(280_000), "partial");
  // Without rates only the token threshold applies.
  const unpriced = (cacheRead: number) =>
    classifyCall({ isFirst: false, usage: usage(cacheRead), expectedRead: 300_000, material: { tokens: 20_000, usd: 0.05 } }).kind;
  assert.equal(unpriced(294_000), "hit");
  assert.equal(unpriced(280_000), "partial");
  // Without thresholds the share decides, as it does for a caller that sets none.
  assert.equal(classifyCall({ isFirst: false, usage: usage(250_000), expectedRead: 300_000 }).kind, "hit");
  // After a model switch the unread part is new content too, so the share decides alone.
  assert.equal(kind(250_000, { modelSwitched: true }), "hit");
  // The classification says why it is a break, so effort evidence can still count the prefix as kept.
  assert.equal(classifyCall({ isFirst: false, usage: usage(250_000), expectedRead: 300_000, material }).shortfall, true);
  assert.equal(classifyCall({ isFirst: false, usage: usage(100_000), expectedRead: 300_000, material }).shortfall, undefined);
});
