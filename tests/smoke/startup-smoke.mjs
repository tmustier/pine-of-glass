#!/usr/bin/env node
// Layer 4: startup smoke (docs/testing.md). Launches the *installed* pi in tmux with this
// repo's extensions loaded from a clean fixture cwd, then asserts on captured panes:
//   1. the [Contextimate] block renders at startup (no model call needed),
//   2. /contextimate compact and expanded actually switch the rendered mode line,
//   3. /reload leaves exactly one estimator block,
//   4. traceline announces itself (extension loaded without crashing the TUI),
//   5. the explicit Meantime feature flag enables /pace through real Pi,
//   6. /pace and /cache render, and both survive the Ctrl+T visibility update,
//   7. the session starts on the trace: reasoning is hidden without a keypress.
// Local-only: needs tmux and the linked Pi runtime. Exits non-zero on failure.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { linkedPiLaunch } from "./pi-launch.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const pi = linkedPiLaunch(repoRoot);
const session = `pog-smoke-${process.pid}`;
const failures = [];

function run(args, opts = {}) {
  return spawnSync(args[0], args.slice(1), { encoding: "utf8", ...opts });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function capture(options = {}) {
  // Scrollback included by default; pass visibleOnly for counts that must not see
  // earlier renders of the same block pushed into history.
  const args = options.visibleOnly
    ? ["tmux", "capture-pane", "-p", "-t", session]
    : ["tmux", "capture-pane", "-p", "-t", session, "-S", "-2000"];
  return run(args).stdout ?? "";
}

function waitFor(label, predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let pane = "";
  while (Date.now() < deadline) {
    pane = capture();
    if (predicate(pane)) return pane;
    sleep(500);
  }
  assert.fail(`${label}: condition not met within ${timeoutMs}ms\n${pane}`);
}

function hideThinkingBlock() {
  try {
    return JSON.parse(readFileSync(join(fixtureHome, ".pi", "agent", "settings.json"), "utf8")).hideThinkingBlock;
  } catch {
    return undefined;
  }
}

function check(label, condition, detail) {
  if (condition) {
    console.log(`ok   ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
    console.error(`FAIL ${label}`);
  }
}

// Preflight.
if (run(["tmux", "-V"]).status !== 0) {
  console.error("tmux not available — smoke test requires a local tmux");
  process.exit(2);
}
if (run([...pi.argv, "--version"]).status !== 0) {
  console.error("linked Pi runtime failed to start");
  process.exit(2);
}

// Isolated HOME: pi resolves its agent dir under os.homedir(), so a fresh HOME guarantees
// none of the user's own extensions/packages load — the only candidates for the estimator
// block are this repo's copies, wired in via the project settings below. This also
// exercises the no-model startup path (no auth in the fresh HOME).
const fixtureHome = mkdtempSync(join(tmpdir(), "pog-smoke-home-"));
mkdirSync(join(fixtureHome, ".pi", "agent"), { recursive: true });

// Fixture cwd: minimal AGENTS.md so a context row exists; settings load this repo's
// extensions explicitly so we exercise the same entry points the published package maps.
const fixtureDir = mkdtempSync(join(tmpdir(), "pog-smoke-"));

// Pre-trust the fixture cwd (and repo root) in the fresh HOME, or pi blocks on its
// "Trust project folder?" dialog before loading .pi settings. macOS temp dirs are
// symlinked under /private, so trust both raw and resolved paths.
const trusted = {};
for (const path of [fixtureDir, repoRoot]) {
  trusted[path] = true;
  trusted[realpathSync(path)] = true;
}
writeFileSync(join(fixtureHome, ".pi", "agent", "trust.json"), JSON.stringify(trusted, null, 2));
writeFileSync(join(fixtureDir, "AGENTS.md"), "# Smoke fixture\nMinimal project context for the startup smoke test.\n");
mkdirSync(join(fixtureDir, ".pi"), { recursive: true });
// Meantime ships disabled. This project-local opt-in proves the public feature-flag
// path against real Pi instead of accidentally relying on a test-only registration.
writeFileSync(join(fixtureDir, ".pi", "pi-meantime.json"), JSON.stringify({ enabled: true }, null, 2));

// Fixture-controlled compact marker: a project skill whose *name* renders as a compact
// scan row (`zz-smoke-probe  ~0.1k …`) but appears in no summary row — a deterministic
// mode tell that does not depend on the running pi having inactive tools.
mkdirSync(join(fixtureDir, ".pi", "skills", "zz-smoke-probe"), { recursive: true });
writeFileSync(
  join(fixtureDir, ".pi", "skills", "zz-smoke-probe", "SKILL.md"),
  "---\nname: zz-smoke-probe\ndescription: Deterministic compact-mode marker for the pine-of-glass startup smoke.\n---\n# zz-smoke-probe\nFixture-only skill; the smoke test greps its scan row to detect compact mode.\n",
);

// Compact scan rows render `name  ~N.Nk …` — the name+token shape distinguishes the
// contextimate scan view from pi's own resource listing, which also names the skill.
const compactScanRow = (text) => /zz-smoke-probe\s+~[\d.]+k/.test(text);
writeFileSync(
  join(fixtureDir, ".pi", "settings.json"),
  JSON.stringify(
    {
      extensions: [
        join(repoRoot, "extensions", "pi-contextimate", "index.ts"),
        join(repoRoot, "extensions", "pi-traceline", "index.ts"),
        join(repoRoot, "extensions", "pi-cachemire", "index.ts"),
        join(repoRoot, "extensions", "pi-meantime", "index.ts"),
      ],
    },
    null,
    2,
  ),
);

let pane = "";
try {
  const launch = run([
    "tmux", "new-session", "-d", "-s", session, "-x", "120", "-y", "45",
    `cd ${JSON.stringify(fixtureDir)} && HOME=${JSON.stringify(fixtureHome)} PI_SKIP_VERSION_CHECK=1 ${pi.shell} --no-session`,
  ]);
  assert.equal(launch.status, 0, `tmux session failed to start: ${launch.stderr}`);

  // 1. Estimator block renders at startup, in summary mode by default. First render can
  // be slow: the fresh HOME means a cold jiti cache for both TS extensions.
  pane = waitFor("startup render", (text) => text.includes("[Contextimate]"), 60000);
  // The header always shows the full cycle legend and the ▸ section glyph appears in
  // every mode now; mode-specific markers are the reliable tell. Summary renders
  // neither compact's scan rows (the fixture skill's name+token row would show) nor
  // the expanded tools-tree note.
  check("summary mode is the startup default", !compactScanRow(pane) && !/readable view/.test(pane));
  check("harness total row rendered", pane.includes("Total harness"));
  check("no extension error surfaced", !/Error loading extension|extension error/i.test(pane));

  // This isolated HOME loads only checkout extensions. Their compact startup list
  // fits in the pane; the expanded list of full paths does not.
  pane = waitFor("startup extension list", (text) => /\[Extensions\]\n\s*\S/.test(text));
  const extensions = /\[Extensions\]\n\s*(.+)/.exec(pane)?.[1] ?? "";
  check("repo contextimate extension loaded", extensions.includes("pi-contextimate"));
  check("repo traceline extension loaded", extensions.includes("pi-traceline"));
  check("repo meantime extension loaded", extensions.includes("pi-meantime"));

  // 7. The fresh HOME has no settings, so Pi's own default shows reasoning. Traceline
  // starts the session on the trace through Pi's toggle, which persists the setting.
  waitFor("session starts with reasoning hidden", () => hideThinkingBlock() === true);
  check("starting on the trace leaves no status caption", !/Thinking blocks: (hidden|visible)/.test(capture()));

  // 2. Mode switching via the slash command actually changes the rendered block.
  run(["tmux", "send-keys", "-t", session, "/contextimate compact", "Enter"]);
  waitFor("compact mode", compactScanRow);

  // Pi 1.x redraws a changed block in place without keeping the old frames in
  // scrollback, so the expanded tools note must fit on screen: grow the window for it.
  run(["tmux", "resize-window", "-t", session, "-x", "120", "-y", "140"]);
  run(["tmux", "send-keys", "-t", session, "/contextimate expanded", "Enter"]);
  waitFor("expanded mode", (text) => /readable view/.test(text));
  run(["tmux", "resize-window", "-t", session, "-x", "120", "-y", "45"]);

  // 3. /reload keeps exactly one estimator block (regression: duplicate insertion).
  // Back to summary first so the block fits the viewport, and count on the visible
  // screen only — scrollback legitimately retains pre-reload renders.
  run(["tmux", "send-keys", "-t", session, "/contextimate summary", "Enter"]);
  sleep(1000);
  run(["tmux", "send-keys", "-t", session, "/reload", "Enter"]);
  waitFor("post-reload render", (text) => text.includes("[Contextimate]"), 60000);
  sleep(2000); // settle: reload re-renders the startup listing
  pane = capture({ visibleOnly: true });
  const blocks = (pane.match(/\[Contextimate\]/g) ?? []).length;
  check("exactly one estimator block after /reload", blocks === 1, `found ${blocks}`);

  // 4. Ctrl+T updates thinking visibility on existing components. The ledger and
  // pace panel must remain, and traceline must suppress Pi's status caption.
  // Capture only the visible screen: scrollback retains pre-toggle frames.
  run(["tmux", "send-keys", "-t", session, "/cache", "Enter"]);
  waitFor("cachemire ledger renders", (text) => text.includes("cache & loop ledger"));
  // Meantime's /pace shares the anchored chat-line machinery; the no-auth fixture has
  // no timed calls, so the honest empty panel is the expected render.
  run(["tmux", "send-keys", "-t", session, "/pace", "Enter"]);
  waitFor("meantime pace panel renders", (text) => text.includes("no timed model calls yet"));
  run(["tmux", "send-keys", "-t", session, "C-t"]);
  // Traceline suppresses pi's "Thinking blocks: hidden/visible" status caption (design
  // language §9.11), so the on-screen text can no longer signal the toggle. The proof
  // the keypress landed is pi persisting hideThinkingBlock into the fixture HOME's
  // settings.json; only then is the caption's absence meaningful. The session started
  // hidden (7), so this press shows reasoning.
  waitFor("ctrl+t persisted hideThinkingBlock", () => hideThinkingBlock() === false);
  sleep(1500); // settle: native visibility update and traceline status suppression
  pane = capture({ visibleOnly: true });
  check(
    "traceline suppresses the Ctrl+T status caption",
    !/Thinking blocks: (hidden|visible)/.test(pane),
    "status line still rendered",
  );
  check("cachemire ledger survives the Ctrl+T visibility update", pane.includes("cache & loop ledger"));
  check("meantime pace panel survives the Ctrl+T visibility update", pane.includes("no timed model calls yet"));
} finally {
  run(["tmux", "send-keys", "-t", session, "/quit", "Enter"]);
  sleep(1000);
  run(["tmux", "kill-session", "-t", session]);
  rmSync(fixtureDir, { recursive: true, force: true });
  rmSync(fixtureHome, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} smoke failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  const paneDump = join(tmpdir(), `${session}-pane.txt`);
  writeFileSync(paneDump, pane);
  console.error(`last captured pane: ${paneDump}`);
  process.exit(1);
}
console.log("\nstartup smoke passed");
