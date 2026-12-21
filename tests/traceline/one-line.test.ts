// The one-line row grammar: status, result-size suffix fitting, path emphasis, fallback
// rendering, and tool-group spacing. Finished calls draw through the public renderer
// (render.ts) with synthetic native call lines; spacing, which reads the assistant rows
// around a call, and streaming rows stay on the live transcript's renderer.
import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import { rightAlignSuffix, tildify } from "../../extensions/_lib/style.ts";
import { dimUnstyledSpans } from "../../extensions/pi-traceline/sgr.ts";
import { bashCrownedHeads } from "../../extensions/pi-traceline/bash-crowns.ts";
import { lineRange, cwdRelativePath } from "../../extensions/pi-traceline/path-rows.ts";
import { diffStatsFromText, diffStatsFromContents, writeDiffStats, mutationDiffStats } from "../../extensions/pi-traceline/write-diff.ts";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";

import { internals } from "../../extensions/pi-traceline/index.ts";
import type { ToolRowLike } from "../../extensions/_lib/chat.ts";
import { assistantBefore, CODED_THEME, completedWriteRow, nativeBashLines, savedTraceRows, THEME_CODES } from "./runtime-fixtures.ts";

const { oneLine, renderTraceRow, setTracelineChat } = internals;

// Without a theme handle, the live transcript's ink falls back to basic raw ANSI (style.ts):
const DIM = "\x1b[90m";

// The stand-in theme's ink per role.
const T = Object.fromEntries(Object.entries(THEME_CODES).map(([role, n]) => [role, `\x1b[38;5;${n}m`]));

type SyntheticComp = Partial<ToolRowLike>;

function toolComp(overrides: SyntheticComp = {}): ToolRowLike {
  return {
    toolName: "read",
    args: { path: `${homedir()}/projects/demo/file.ts`, offset: 1, limit: 40 },
    result: { content: [{ type: "text", text: "x".repeat(1437) }], isError: false },
    isPartial: false,
    render: () => [],
    setExpanded: () => {},
    callRendererComponent: { render: () => [`read ~/projects/demo/file.ts:1-40`] },
    ...overrides,
  };
}

// Finished calls as one block, each row's first line, in the themed stand-in's ink.
function rowsOf(rows: readonly ToolRowLike[], width: number, cwd?: string): string[] {
  return savedTraceRows(rows, width, { theme: CODED_THEME, cwd }).map((lines) => lines[0]!);
}
const rowOf = (row: ToolRowLike, width: number, cwd?: string) => rowsOf([row], width, cwd)[0]!;

// A finished bash call's row, wide enough that nothing is cut: its body ink is on show.
function bashRow(command: string, over: SyntheticComp = {}): string {
  return rowOf(toolComp({
    toolName: "bash",
    args: { command },
    result: { content: [{ type: "text", text: "ok" }], isError: false },
    callRendererComponent: { render: () => [`$ ${command}`] },
    ...over,
  }), 400);
}

beforeEach(() => {
  setTracelineChat(undefined);
});

test("read ranges keep their user-facing grammar", () => {
  assert.equal(lineRange({ offset: 1, limit: 20 }), ":1-20");
  assert.equal(lineRange({ offset: 5 }), ":5");
  assert.equal(lineRange({ limit: 300 }), ":1-300");
  assert.equal(lineRange({}), "");
  assert.equal(tildify(`${homedir()}/x/y`), "~/x/y");
});

test("suffix fitting: right-aligned, never overlapping, suffix wins when starved", () => {
  const invocation = "read ~/projects/demo/some/deeply/nested/path/file.ts:1-40";
  const suffix = "9.9k ch";
  for (let width = 1; width <= 120; width++) {
    const out = rightAlignSuffix(invocation, suffix, width);
    assert.ok(visibleWidth(out) <= width, `width ${width}: ${visibleWidth(out)} cols`);
    if (width > suffix.length + 2) {
      assert.ok(stripAnsi(out).endsWith(suffix), `width ${width} must keep the suffix`);
    }
  }
});

test("one-line read row: rail + emphasized path, range kept, suffix right-aligned", () => {
  const line = rowOf(toolComp(), 80);
  const visible = stripAnsi(line);
  assert.ok(visibleWidth(line) <= 80);
  assert.ok(visible.startsWith("  ▏ › read ~/projects/demo/file.ts:1-40"), visible);
  assert.ok(line.startsWith(`  ${T.dim}▏\x1b[39m `), `the rail must be dim block chrome, one gutter in: ${JSON.stringify(line)}`);
  assert.ok(visible.endsWith("1.4k ch"), visible);
  // Emphasis dims the directory separately from the basename — which renders L0-bold
  // (§9.3), never prose-plain — while the range keeps Pi's warning treatment.
  assert.ok(line.includes(`${T.dim}~/projects/demo/\x1b[39m`), `directory must be dimmed: ${JSON.stringify(line)}`);
  assert.ok(line.includes("\x1b[1mfile.ts\x1b[22m"), "basename must be bold, not prose-plain");
  assert.ok(line.includes(`${T.warning}:1-40\x1b[39m`), `line range must stay warning: ${JSON.stringify(line)}`);
});

test("mutation diff stats ride inline on the basename for edit rows (§9.5)", () => {
  const diff = [
    " 10 context before",
    "+11 added one",
    "+12 added two",
    "-13 removed one",
    " 14 context after",
  ].join("\n");
  const comp = toolComp({
    toolName: "edit",
    args: { path: `${homedir()}/projects/demo/file.ts` },
    result: { content: [{ type: "text", text: "Successfully replaced 1 block." }], isError: false, details: { diff } },
    callRendererComponent: { render: () => ["edit ~/projects/demo/file.ts"] },
  });

  assert.deepEqual(diffStatsFromText("--- a/file\n+++ b/file\n+1 real add\n-2 real remove"), { added: 1, removed: 1 });
  assert.deepEqual(mutationDiffStats(comp), { added: 2, removed: 1 });
  // The diff is no longer a right-column fact (§9.5): there is no suffix, and the
  // magnitude rides the basename it changed instead.
  const visible = stripAnsi(rowOf(comp, 90));
  assert.ok(visible.includes("edit ~/projects/demo/file.ts +2 -1"), visible);
  assert.ok(visible.endsWith("+2 -1"), visible);
});

test("mutations carry +/- inline and drop out of the fact columns (§9.5/§9.7)", () => {
  const writeCwd = mkdtempSync(join(tmpdir(), "traceline-write-block-"));
  try {
    const edit = (path: string, diff: string) =>
      toolComp({
        toolName: "edit",
        args: { path: `${homedir()}/projects/demo/${path}` },
        callRendererComponent: { render: () => [`edit ~/projects/demo/${path}`] },
        result: { content: [{ type: "text", text: "ok." }], isError: false, details: { diff } },
      });
    const both = edit("src/a.ts", "+x\n".repeat(4) + "-x\n".repeat(9));
    const minusOnly = edit("src/b.ts", "-x\n");
    const plusOnly = completedWriteRow(writeCwd, "src/c.ts", "x\n".repeat(18));
    const read = toolComp({
      toolName: "read",
      args: { path: `${homedir()}/projects/demo/src/d.ts` },
      callRendererComponent: { render: () => ["read ~/projects/demo/src/d.ts"] },
      result: { content: [{ type: "text", text: "y".repeat(14200) }], isError: false },
    });
    // A write's +N -M comes from the live pre-write snapshot, so this block renders live.
    setTracelineChat({ children: [both, minusOnly, plusOnly, read] });
    const [a, b, c, d] = [both, minusOnly, plusOnly, read].map((row) => stripAnsi(oneLine(row, 80)));
    // The diff rides the basename (§9.5): adjacent to the file it changed,
    // add-green / remove-red, zero side dropped.
    assert.ok(a!.includes("src/a.ts +4 -9"), a);
    assert.ok(b!.includes("src/b.ts -1"), b);
    assert.ok(c!.includes("src/c.ts +18"), c);
    // Mutations spend no right-column ink (§9.5): no size cell, so each row ends at
    // its inline diff and never prints ` ch`.
    for (const l of [a, b, c]) assert.ok(!l!.includes(" ch"), `mutation must carry no size cell: ${l}`);
    assert.ok(a!.endsWith("+4 -9"), a);
    assert.ok(b!.endsWith("-1"), b);
    assert.ok(c!.endsWith("+18"), c);
    // Mutations opting out does not silence a real fact-bearing neighbour: the read
    // keeps its right-aligned size cell.
    assert.ok(d!.endsWith("14.2k ch"), d);
  } finally {
    setTracelineChat(undefined);
    rmSync(writeCwd, { recursive: true, force: true });
  }
});

test("edit preview diff stats show before a result exists", () => {
  const comp = toolComp({
    toolName: "edit",
    args: { path: `${homedir()}/projects/demo/file.ts` },
    result: undefined,
    isPartial: true,
    callRendererComponent: {
      preview: { diff: "+1 pending add\n-2 pending remove", firstChangedLine: 1 },
      render: () => ["edit ~/projects/demo/file.ts"],
    },
  });

  const visible = stripAnsi(oneLine(comp, 80));
  assert.ok(visible.endsWith("+1 -1"), visible);
});

test("write rows use a pre-execution snapshot for +N -M stats", () => {
  const dir = mkdtempSync(join(tmpdir(), "traceline-write-"));
  try {
    const path = join(dir, "fixture.txt");
    writeFileSync(path, "one\ntwo\nthree\n", "utf8");
    const content = "one\nTWO\nthree\nfour\n";
    assert.deepEqual(diffStatsFromContents("one\ntwo\n", "one\ntwo\nthree\n"), { added: 1, removed: 0 });
    const comp = completedWriteRow(dir, path, content);
    assert.deepEqual(writeDiffStats(comp), { added: 2, removed: 1 });
    // The diff rides the basename (§9.5); there is no suffix. The snapshot is the live
    // session's, taken as the call starts, so the row renders live.
    const visible = stripAnsi(oneLine(comp, 100));
    assert.ok(visible.includes("write"), visible);
    assert.ok(visible.endsWith("+2 -1"), visible);
    assert.ok(!visible.includes(" ch"), visible);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("new write rows count all written lines as additions", () => {
  const dir = mkdtempSync(join(tmpdir(), "traceline-write-new-"));
  try {
    const path = join(dir, "new.txt");
    const comp = completedWriteRow(dir, path, "alpha\nbeta\n");
    assert.deepEqual(writeDiffStats(comp), { added: 2, removed: 0 });
    // Zero sides drop (§9.7): a new-file write never wears a `-0`. The `+2` rides
    // inline on the basename now (§9.5), so there is no suffix.
    const visible = stripAnsi(oneLine(comp, 100));
    assert.ok(visible.endsWith("+2"), visible);
    assert.ok(!visible.includes(" ch"), visible);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("result-size suffix severity: dim while healthy, warning ≥10k ch, error ≥50k ch", () => {
  const row = (chars: number | undefined) => rowOf(toolComp({
    result: chars === undefined ? undefined : { content: [{ type: "text", text: "x".repeat(chars) }], isError: false },
  }), 80);
  const bare = "  ▏ › read ~/projects/demo/file.ts:1-40";
  assert.ok(row(1_437).includes(`${T.dim}1.4k ch`), "healthy sizes stay dim");
  assert.ok(row(10_000).includes(`${T.warning}10.0k ch`), "≥10k ch must tint warning");
  assert.ok(row(50_000).includes(`${T.error}50.0k ch`), "≥50k ch must tint error");
  assert.equal(stripAnsi(row(undefined)).trimEnd(), bare, "a call without a result has no size");
  assert.ok(stripAnsi(row(50_000)).endsWith("  50.0k ch"));

  // A fact suffix must carry a fact (§9.7): below 100 ch there is no suffix at all.
  assert.equal(stripAnsi(row(0)).trimEnd(), bare);
  assert.equal(stripAnsi(row(99)).trimEnd(), bare);
  assert.ok(stripAnsi(row(100)).endsWith("  0.1k ch"));
  // Thresholds from the family config (~/.pi/agent/pi-traceline.json) set the live
  // transcript's ink: tests/contract/pi-traceline-size-thresholds.test.ts.
});

test("ink derives from the theme when one is active", () => {
  const line = rowOf(toolComp(), 80);
  assert.ok(line.includes(`${T.dim}~/projects/demo/`), `directory must use theme dim: ${JSON.stringify(line)}`);
  assert.ok(line.includes(`${T.success}›`), "bullet ink must use the theme success role");
  assert.ok(line.includes(`${T.text}\x1b[1mread\x1b[22m`), "verb must use the neutral theme text role");
  assert.ok(line.includes(`${T.warning}:1-40`), "line range must use the theme warning role");
  assert.ok(line.includes(`${T.dim}1.4k ch`), "healthy suffix must use theme dim");
  assert.ok(!line.includes(DIM), "no raw fallback grey may leak while a theme is active");
});

test("the cut is a column: a block shares one body budget so ellipses and tails align (§9.8)", () => {
  const longBash = (cmd: string, over: SyntheticComp = {}) =>
    toolComp({
      toolName: "bash",
      args: { command: cmd },
      callRendererComponent: { render: () => [`$ ${cmd}`] },
      ...over,
    });
  // Two long rows, different suffix widths: bare size vs diff · size.
  const a = longBash(
    "grep -rni 'gate\\|mark\\|held\\|released\\|wheel\\|autopilot' src/data src/content --include='*.astro' -l",
    { result: { content: [{ type: "text", text: "y".repeat(200) }], isError: false } },
  );
  const b = longBash(
    "sed -n 195,250p src/data/site.ts && grep -n 'mark\\|gate' DESIGN.md | grep -vi 'market' | head -20",
    {
      toolName: "edit",
      args: { path: `${homedir()}/projects/demo/src/data/site.ts` },
      callRendererComponent: { render: () => ["edit ~/projects/demo/src/data/site.ts"] },
      result: {
        content: [{ type: "text", text: "z".repeat(1400) }],
        isError: false,
        details: { diff: "+12\n+x\n-3\n" },
      },
    },
  );
  const c = longBash(
    "git log --oneline --graph --decorate --all --color=never --since='2 weeks ago' -n 50 | head -30",
    { result: { content: [{ type: "text", text: "w".repeat(200) }], isError: false } },
  );
  const rows = rowsOf([a, b, c], 80).map(stripAnsi);
  const lines = [rows[0]!, rows[2]!];
  const cuts = lines.map((l) => l.indexOf("…"));
  assert.ok(cuts[0]! > 0, `expected truncation: ${JSON.stringify(lines[0])}`);
  assert.equal(cuts[0], cuts[1], `ellipsis columns differ: ${JSON.stringify(lines)}`);
  // Tails end flush at one column: the body ends where the block's widest suffix begins.
  const bodyEnds = lines.map((l) => l.slice(0, l.lastIndexOf(" ch") - 4).trimEnd().length);
  assert.equal(bodyEnds[0], bodyEnds[1], `tail-end columns differ: ${JSON.stringify(lines)}`);
});

test("reserve holds a body to the shared block budget (§9.8)", () => {
  const body = "x".repeat(100);
  const out = stripAnsi(rightAlignSuffix(body, "0.2k ch", 80, undefined, 20));
  assert.equal(out.length, 80);
  assert.ok(out.endsWith("0.2k ch"), "suffix stays right-aligned at the edge");
  // body budget = 80 - max(7+2, 20) = 60; the gap absorbs the difference
  assert.equal(out.slice(60, 73), " ".repeat(13), JSON.stringify(out));
  // a suffix-less row under the same reserve cuts at the same column
  const bare = stripAnsi(rightAlignSuffix(body, "", 80, undefined, 20));
  assert.equal(bare.length, 60);
});

test("the right edge breathes: 2-col inset and a ≥2-space body↔suffix gap (§9.1)", () => {
  // A truncated row with a suffix: the suffix column ends 2 columns short of the
  // terminal edge, and the body tail sits ≥2 spaces before the suffix.
  const command = `grep -rni 'pattern' ${"src/a src/b ".repeat(12)}-l`;
  const comp = toolComp({
    toolName: "bash",
    args: { command },
    callRendererComponent: { render: () => [`$ ${command}`] },
    result: { content: [{ type: "text", text: "y".repeat(200) }], isError: false },
  });
  const line = stripAnsi(rowOf(comp, 80));
  assert.equal(line.length, 78, `row must end 2 columns short of the edge: ${JSON.stringify(line)}`);
  assert.ok(line.endsWith("0.2k ch"), line);
  assert.ok(line.includes("  0.2k ch"), `≥2-space gap before the suffix: ${JSON.stringify(line)}`);
  // Direct style-level check: a full body leaves exactly two spaces before its suffix.
  const flush = stripAnsi(rightAlignSuffix("x".repeat(100), "0.2k ch", 40));
  assert.equal(flush.length, 40);
  assert.ok(flush.includes("  0.2k ch") && !flush.includes("   0.2k ch"), JSON.stringify(flush));
});

test("size column is block-scoped: one row over the floor lights every cell (§9.7)", () => {
  // Reads of files in different directories, so no run folds (§9.9).
  const tiny = (dir: string) =>
    toolComp({
      args: { path: `${homedir()}/${dir}/notes.md` },
      result: { content: [{ type: "text", text: "ok" }], isError: false },
      callRendererComponent: { render: () => [`read ~/${dir}/notes.md`] },
    });
  const big = toolComp();

  // Isolated all-tiny block: no size suffixes at all — the right edge stays clean.
  const clean = rowsOf([tiny("alpha"), tiny("beta")], 80).map(stripAnsi);
  assert.equal(clean.length, 2);
  for (const line of clean) assert.ok(!line.includes(" ch"), line);

  // Mixed block: the 1.4k row lights the column; tiny neighbours render their cells.
  const lit = rowsOf([tiny("alpha"), big, tiny("beta")], 80).map(stripAnsi);
  assert.equal(lit.length, 3);
  assert.ok(lit[0]!.endsWith("  0.0k ch"), lit[0]);
  assert.ok(lit[2]!.endsWith("  0.0k ch"), lit[2]);

  // Visible prose breaks the block: across it, a tiny row stays clean. Prose is the
  // live transcript's assistant rows, so this part renders there.
  const e = tiny("alpha");
  const prose = assistantBefore([e], [{ type: "text", text: "done reading" }]);
  setTracelineChat({ children: [big, prose, e] });
  assert.ok(!stripAnsi(oneLine(e, 80)).includes(" ch"));
  setTracelineChat(undefined);
});

test("path emphasis dims the boring prefix: block-common directory or cwd, tail bold (§9.5)", () => {
  const home = homedir();
  const edit = (path: string, cwd?: string) =>
    toolComp({
      toolName: "edit",
      args: { path },
      cwd,
      callRendererComponent: { render: () => [`edit ${tildify(path)}`] },
    });

  // Divergence under a shared src/: the common prefix dims, divergent dirs go bold.
  const p1 = edit(`${home}/projects/site/src/pages/product.astro`);
  const p2 = edit(`${home}/projects/site/src/data/site.ts`);
  const p3 = edit(`${home}/projects/site/src/components/Cta.astro`);
  const line = rowsOf([p1, p2, p3], 100)[0]!;
  assert.ok(line.includes(`${T.dim}~/projects/site/src/\x1b[39m`), `common prefix dims: ${JSON.stringify(line)}`);
  assert.ok(line.includes("\x1b[1mpages/product.astro\x1b[22m"), `divergent tail bold: ${JSON.stringify(line)}`);

  // cwd is boring by default — and collapses to ./ (§9.5): the in-repo path renders
  // cwd-relative behind a dim ./ while the out-of-cwd neighbour keeps its absolute form.
  const inRepo = edit(`${home}/projects/site/src/lib/util.ts`, `${home}/projects/site`);
  const inTmp = edit("/tmp/scratch-note.md", `${home}/projects/site`);
  assert.equal(cwdRelativePath(inRepo, String(inRepo.args?.path)), "./src/lib/util.ts");
  const repoLine = rowsOf([inRepo, inTmp], 100)[0]!;
  assert.ok(repoLine.includes(`${T.dim}./\x1b[39m`), `collapsed cwd dims: ${JSON.stringify(repoLine)}`);
  assert.ok(repoLine.includes("\x1b[1msrc/lib/util.ts\x1b[22m"), `sub-cwd tail bold: ${JSON.stringify(repoLine)}`);

});

test("cwd collapses to ./: two columns of ambient context instead of thirty (§9.5)", () => {
  const home = homedir();
  const cwd = `${home}/projects/site`;
  const read = (path: string) =>
    toolComp({ args: { path }, cwd, callRendererComponent: { render: () => [`read ${tildify(path)}`] } });

  // Lone in-repo row: dim ./dir/, bold basename — calm, short, unambiguous.
  const line = rowOf(read(`${cwd}/src/pages/product.astro`), 100);
  assert.ok(stripAnsi(line).includes("read ./src/pages/product.astro"), JSON.stringify(stripAnsi(line)));
  assert.ok(line.includes(`${T.dim}./src/pages/\x1b[39m`), JSON.stringify(line));
  assert.ok(line.includes("\x1b[1mproduct.astro\x1b[22m"), JSON.stringify(line));

  // Outside cwd the tildified absolute form survives — the asymmetry is the information.
  assert.ok(stripAnsi(rowOf(read(`${home}/reference/notes.md`), 100)).includes("read ~/reference/notes.md"));

  // A block diverging at the repo root brightens whole relative paths past the dim ./.
  const [a, b] = rowsOf([read(`${cwd}/README.md`), read(`${cwd}/src/data/site.ts`)], 100);
  assert.ok(a!.includes("\x1b[1mREADME.md\x1b[22m"), JSON.stringify(a));
  assert.ok(b!.includes("\x1b[1msrc/data/site.ts\x1b[22m"), JSON.stringify(b));

  // But ./ counts like ~: a block diverging under one src/ dims ./src/ as shared.
  const lineC = rowsOf([read(`${cwd}/src/pages/product.astro`), read(`${cwd}/src/data/site.ts`)], 100)[0]!;
  assert.ok(lineC.includes(`${T.dim}./src/\x1b[39m`), JSON.stringify(lineC));
  assert.ok(lineC.includes("\x1b[1mpages/product.astro\x1b[22m"), JSON.stringify(lineC));
});

test("status lives in the bullet: error, running and success ink; verbs neutral", () => {
  const success = rowOf(toolComp(), 80);
  const error = rowOf(toolComp({ result: { content: [], isError: true } }), 80);
  const running = rowOf(toolComp({ result: undefined, isPartial: true }), 80);
  assert.ok(success.includes(`${T.success}›`), "success bullet");
  assert.ok(error.includes(`${T.error}›`), "error bullet");
  assert.ok(running.includes(`${T.accent}›`), "running bullet (the theme's accent)");

  // Verbs are neutral bold (design language §2/§9.2); only a failed call tints its verb.
  assert.ok(success.includes(`${T.text}\x1b[1mread\x1b[22m`), "healthy verb must be neutral bold");
  assert.ok(!success.includes(`${T.success}\x1b[1mread`), "healthy verb must not be success-tinted");
  assert.ok(error.includes(`${T.error}\x1b[1mread\x1b[22m`), "failed verb keeps the error tint");
});

test("errors tint the discriminators: basename and bash head go error-bold on failed rows (§9.2)", () => {
  const failedRead = rowOf(toolComp({ result: { content: [], isError: true } }), 80);
  assert.ok(failedRead.includes(`${T.error}\x1b[1mread\x1b[22m`), `failed verb error-bold: ${JSON.stringify(failedRead)}`);
  assert.ok(failedRead.includes(`${T.error}\x1b[1mfile.ts\x1b[22m`), `failed basename error-bold: ${JSON.stringify(failedRead)}`);

  const failedBash = rowOf(
    toolComp({
      toolName: "bash",
      args: { command: "npm test" },
      result: { content: [{ type: "text", text: "boom" }], isError: true },
      callRendererComponent: { render: () => ["$ npm test"] },
    }),
    80,
  );
  assert.ok(failedBash.includes(`${T.error}\x1b[1m$\x1b[22m`), `failed $ error-bold: ${JSON.stringify(failedBash)}`);
  assert.ok(failedBash.includes(`${T.error}\x1b[1mnpm\x1b[22m`), `failed head error-bold: ${JSON.stringify(failedBash)}`);
  assert.ok(failedBash.includes(`${T.dim} test`), `failed args stay dim: ${JSON.stringify(failedBash)}`);

  // Healthy rows untouched: discriminators stay neutral text-bold.
  const healthy = rowOf(toolComp(), 80);
  assert.ok(healthy.includes(`${T.text}\x1b[1mfile.ts\x1b[22m`), `healthy basename text-bold: ${JSON.stringify(healthy)}`);
});

test("no plain ink in native rows: unstyled spans demote to dim, accents and bold survive (§9.6)", () => {
  const comp = toolComp({
    toolName: "grep",
    args: { pattern: "TOOL" },
    callRendererComponent: { render: () => ["grep \x1b[36mTOOL\x1b[0m in extensions/ \x1b[1mnow\x1b[22m"] },
  });
  const line = rowOf(comp, 100);
  assert.ok(line.includes("\x1b[36mTOOL\x1b[0m"), `deliberate accents survive: ${JSON.stringify(line)}`);
  assert.ok(line.includes(`${T.dim} in extensions/ \x1b[39m`), `unstyled spans demote to dim: ${JSON.stringify(line)}`);
  assert.ok(line.includes("\x1b[1mnow\x1b[22m") && !line.includes(`${T.dim}now`), `bold-only spans survive: ${JSON.stringify(line)}`);

  // Unit edges: OSC sequences pass through untouched and are never counted as text.
  const osc = "\x1b]8;;https://x.test\x1b\\\x1b[35mlink\x1b[0m\x1b]8;;\x1b\\ tail";
  const out = dimUnstyledSpans(osc, CODED_THEME);
  assert.ok(out.includes("\x1b]8;;https://x.test\x1b\\"), `OSC preserved: ${JSON.stringify(out)}`);
  assert.ok(out.includes(`${T.dim} tail`) || out.includes(`${T.dim}tail`), `trailing plain text dims: ${JSON.stringify(out)}`);
});

test("fallback rendering when a tool has no native call renderer", () => {
  const comp = toolComp({ toolName: "mcp", args: { foo: "bar" }, callRendererComponent: undefined, result: undefined, isPartial: true });
  const visible = stripAnsi(rowOf(comp, 80));
  assert.ok(visible.includes('mcp {"foo":"bar"}'), visible);
});

test("bash rows: timeout stripped, $ anchors bold, head command L0-bold, rest one dim grey", () => {
  const command = "pwd && git remote -v 2>/dev/null | head -5";
  const comp = toolComp({
    toolName: "bash",
    args: { command, timeout: 10 },
    callRendererComponent: {
      render: () => [`$ ${command} (timeout 10s)`],
    },
  });
  const line = rowOf(comp, 120);
  const visible = stripAnsi(line);
  assert.ok(!visible.includes("timeout"), `timeout boilerplate must be stripped: ${visible}`);
  assert.ok(visible.includes("$ pwd && git remote -v 2>/dev/null | head -5"), visible);
  assert.ok(line.includes(`${T.text}\x1b[1m$\x1b[22m`), "the $ prompt anchors the row in neutral bold");
  // Everything between crowns dims in maximal runs — middleTruncate replays the
  // active ink after a cut (§5), so a run survives truncation without stranding its tail.
  assert.ok(line.includes(`${T.dim} && \x1b[39m`), `the operator must sit in a dim run: ${JSON.stringify(line)}`);
  assert.ok(line.includes(`${T.dim} remote -v 2>/dev/null | head -5\x1b[39m`), "arguments, redirects, and pipe filters share one dim run");

  // With a theme (design language §2/§9.3/§9.4): one supporting grey — each
  // command's head word renders L0-bold, the bash row's basename; arguments and
  // plumbing all sit at L3-dim. No muted level in a bash body (a gist line is §9.15's exception).
  const body = bashRow("pwd && git remote -v 2>/dev/null");
  assert.ok(body.includes(`${T.text}\x1b[1mpwd\x1b[22m`), `head command must be bold text: ${JSON.stringify(body)}`);
  assert.ok(body.includes(`${T.dim} && `), `operators must be dim: ${JSON.stringify(body)}`);
  assert.ok(body.includes(`${T.text}\x1b[1mgit\x1b[22m`), `&& starts a new command — its head is bold (§9.4): ${JSON.stringify(body)}`);
  assert.ok(body.includes(`${T.dim} remote -v`), `arguments of later commands stay dim: ${JSON.stringify(body)}`);
  assert.ok(!body.includes(T.muted), `no muted ink in a bash body: ${JSON.stringify(body)}`);

  // Env assignments are not the command: the head scans past them.
  const env = bashRow("FOO=1 npm test");
  assert.ok(env.includes(`${T.dim}FOO=1 \x1b[39m`), `assignments dim: ${JSON.stringify(env)}`);
  assert.ok(env.includes(`${T.text}\x1b[1mnpm\x1b[22m`), `head after assignments is bold text: ${JSON.stringify(env)}`);
  assert.ok(env.includes(`${T.dim} test`), `arguments dim: ${JSON.stringify(env)}`);

  // After a ⋯ && elision the head of the surviving command stays bright.
  const elided = bashRow("\u22ef && npm run typecheck");
  assert.ok(stripAnsi(elided).startsWith("  ▏ › $ \u22ef && npm"), stripAnsi(elided));
  assert.ok(elided.includes(`${T.text}\x1b[1mnpm\x1b[22m`), `head after ⋯ must be bold text: ${JSON.stringify(elided)}`);
  assert.ok(elided.includes(`${T.dim} run typecheck`), `tail arguments dim: ${JSON.stringify(elided)}`);

  // Unit edges: heredoc markers dim; quoted near-misses stay data.
  assert.ok(bashRow("cat <<'EOF'").includes(`${T.dim} <<'EOF'\x1b[39m`));
  assert.equal(stripAnsi(bashRow("echo 'a&&b'")).trimEnd(), "  ▏ › $ echo 'a&&b'", "unspaced quoted operators are left alone");
  assert.ok(!bashRow("echo 'a&&b'").includes(`${T.dim}&&`), "a quoted && must not be split out");
});

test("real command heads are bold: sequencers re-arm, filters stay dim, crowns are rationed (§9.4)", () => {
  const bold = (word: string) => `${T.text}\x1b[1m${word}\x1b[22m`;

  // Sequencers start new commands, but the crown is rationed (§9.4): the cd
  // preamble and the printf plumbing demote, and the real command pops.
  const chain = bashRow("cd /tmp/x && printf 'HEAD ' ; git rev-parse HEAD | head -3");
  assert.ok(chain.includes(bold("git")), `git is the row's real command: ${JSON.stringify(chain)}`);
  assert.ok(!chain.includes(bold("cd")), `a cd preamble never outshines the point: ${JSON.stringify(chain)}`);
  assert.ok(!chain.includes(bold("printf")), `plumbing demotes beside a real command: ${JSON.stringify(chain)}`);
  assert.ok(chain.includes(`${T.dim} rev-parse HEAD`), `arguments stay dim: ${JSON.stringify(chain)}`);
  // A pipe continues the command: `head -3` is a filter and stays dim (§9.4).
  assert.ok(!chain.includes(bold("head")), `pipe tails must not bold: ${JSON.stringify(chain)}`);

  // Flattened line breaks are new commands; a `set -…` preamble demotes (§9.4)
  // and consumes its own slot, so its flag arguments cannot inherit the crown.
  const script = bashRow("set -euo pipefail \u21b5 mkdir -p /tmp/x \u21b5 npm pack");
  for (const head of ["mkdir", "npm"]) {
    assert.ok(script.includes(bold(head)), `${head} must be a bold head: ${JSON.stringify(script)}`);
  }
  assert.ok(!script.includes(bold("set")), `set -euo pipefail is throat-clearing: ${JSON.stringify(script)}`);
  assert.ok(!script.includes(bold("pipefail")), `set consumes its own slot: ${JSON.stringify(script)}`);

  // Env assignments still scan past, per command.
  const env = bashRow("FOO=1 npm test && BAR=2 node x.js");
  assert.ok(env.includes(bold("npm")) && env.includes(bold("node")), JSON.stringify(env));
  assert.ok(env.includes(`${T.dim} test && BAR=2 \x1b[39m`), `assignments and operators share the dim run: ${JSON.stringify(env)}`);

  // Heredoc bodies are inert: no heads between <<TAG and its terminator, and quote
  // tracking suspends (§9.4) — a heredoc apostrophe cannot silence later commands.
  const heredoc = bashRow("cat <<'EOF' \u21b5 alpha don't beta \u21b5 EOF \u21b5 git diff");
  assert.ok(heredoc.includes(bold("cat")), JSON.stringify(heredoc));
  assert.ok(!heredoc.includes(bold("alpha")), `heredoc body lines are data, not commands: ${JSON.stringify(heredoc)}`);
  assert.ok(!heredoc.includes(bold("EOF")), `the terminator is not a command: ${JSON.stringify(heredoc)}`);
  assert.ok(heredoc.includes(bold("git")), `after the terminator, heads re-arm: ${JSON.stringify(heredoc)}`);
  // Trailing plumbing after a heredoc still demotes beside the real command.
  const heredocEcho = bashRow("cat <<'EOF' \u21b5 alpha \u21b5 EOF \u21b5 echo done");
  assert.ok(heredocEcho.includes(bold("cat")) && !heredocEcho.includes(bold("echo")), JSON.stringify(heredocEcho));

  // A ↵ inside an open quote is data (§9.4): a flattened inline script crowns
  // its interpreter once and nothing inside the string; the closing quote is
  // apparatus (§9.4) and the pipe filter cannot inherit the crown.
  const closer = bashRow("node -e ' \u21b5 const x = 1; \u21b5 ' | tail -2");
  assert.ok(closer.includes(bold("node")), JSON.stringify(closer));
  assert.ok(!closer.includes(bold("const")), `quoted script lines are data, not commands: ${JSON.stringify(closer)}`);
  assert.ok(!closer.includes(bold("'")), `a lone quote is not a head: ${JSON.stringify(closer)}`);
  assert.ok(!closer.includes(bold("tail")), `the filter must not inherit the crown: ${JSON.stringify(closer)}`);
  const bracket = bashRow("[ -f dist ] && echo ok");
  assert.ok(!bracket.includes(bold("[")) && !bracket.includes(bold("-f")), JSON.stringify(bracket));
  assert.ok(bracket.includes(bold("echo")), `with no real command, the first operative head keeps the crown (§9.4): ${JSON.stringify(bracket)}`);

  // Failed rows tint every crowned head error (§9.2 × §9.4).
  const red = bashRow("pwd && git push", { result: { content: [], isError: true } });
  assert.ok(red.includes(`${T.error}\x1b[1mpwd\x1b[22m`), JSON.stringify(red));
  assert.ok(red.includes(`${T.error}\x1b[1mgit\x1b[22m`), JSON.stringify(red));
});

test("crown selection over real shell shapes: attached ;, quote state, preambles, plumbing (§9.4)", () => {
  const crowns = (body: string) => bashCrownedHeads(body).map((head) => body.slice(head.start, head.end));

  // The corpus poster child: an attached `;` sequences like the space-delimited form,
  // so the informative ps/tmux crown while echo fallbacks and `|| true` stay glue.
  assert.deepEqual(
    crowns("sleep 60; ps -p 7075 -o pid= 2>/dev/null && echo still-up || echo gone; tmux list-sessions 2>/dev/null | grep -c monaco || true"),
    ["sleep", "ps", "tmux"],
  );

  // Preambles demote beside a real command — wherever they sit — but a row that is
  // nothing but preamble keeps its head (§9.4: no row goes dark).
  assert.deepEqual(crowns("cd /tmp/x && git pull"), ["git"]);
  assert.deepEqual(crowns("mkdir -p /tmp/x && cd /tmp/x && npm init -y"), ["mkdir", "npm"]);
  assert.deepEqual(crowns("set -e; make build"), ["make"]);
  assert.deepEqual(crowns("cd /tmp/x"), ["cd"]);
  assert.deepEqual(crowns("cd /a && cd /b"), ["cd"]);

  // Plumbing keeps the crown only when no real command is present.
  assert.deepEqual(crowns("echo hi > f.txt"), ["echo"]);
  assert.deepEqual(crowns("cd /tmp && echo hi"), ["echo"]);
  assert.deepEqual(crowns("test -d node_modules && echo yes || echo no"), ["test"]);

  // Quote state silences operators: a `;` or ↵ inside a string is data.
  assert.deepEqual(crowns("git commit -m 'fix; done'"), ["git"]);
  assert.deepEqual(crowns("curl -sS https://api.example.com \u21b5 -H 'Authorization: Bearer x' \u21b5 -d '{\"a\": 1}'"), ["curl"]);
  assert.deepEqual(crowns("python3 - <<'PY' \u21b5 import json \u21b5 print(1) \u21b5 PY"), ["python3"]);

  // Closers pass the crown through; find's escaped \\; never sequences.
  assert.deepEqual(crowns("for i in 1 2; do gh issue view $i; done"), ["for", "gh"]);
  assert.deepEqual(crowns("find . -name '*.ts' -exec grep -l foo {} \\;"), ["find"]);

  // The substituted command wears the crown, and an attached `;` after it re-arms once the quotes close.
  assert.deepEqual(crowns("pane=$(tmux list-panes -F '#{pane_pid}'); ps -p 7 -o pid="), ["tmux", "ps"]);

  // Parens are apparatus: classification and the crown read the inner word, so a
  // subshell close cannot smuggle `true)` past the vocabulary.
  assert.deepEqual(crowns("(cd /tmp && make) || true"), ["make"]);
  assert.deepEqual(crowns("(echo hi)"), ["echo"]);
});

test("multiline bash flattens to one line: tail survives, breaks marked, timeout stripped (#10)", () => {
  // The issue #10 shape: an inline python heredoc-ish command plus chained tmux checks,
  // where the first rendered line alone (`$ python3 -c "`) says nothing.
  const command = [
    'python3 -c "',
    "  import json",
    "  d=json.load(open(p))",
    '  " && tmux send-keys -t pog-th BTab && tmux capture-pane -p | tail -4',
  ].join("\n");
  const comp = toolComp({
    toolName: "bash",
    args: { command, timeout: 70 },
    callRendererComponent: { render: () => nativeBashLines(command, 70) },
  });
  const line = rowOf(comp, 160);
  const visible = stripAnsi(line);
  assert.ok(visible.startsWith('  ▏ › $ python3 -c "'), visible);
  assert.ok(visible.includes("capture-pane"), `operative tail must survive: ${visible}`);
  assert.ok(visible.includes("\u21b5"), `original line breaks must be marked: ${visible}`);
  assert.match(line, new RegExp(`\x1b\\[38;5;${THEME_CODES.dim}m[^\x1b]*\u21b5`), "break marks must sit inside a dim run");
  assert.ok(!visible.includes("timeout"), `timeout boilerplate stays stripped after flatten: ${visible}`);

  // Narrow widths fit this compound row by command (§9.8): every crowned head survives.
  const narrow = stripAnsi(rowOf(comp, 60));
  assert.ok(narrow.includes("python3"), narrow);
  assert.equal(narrow.match(/\btmux\b/g)?.length, 2, narrow);

});

test("hyperlinked read rows (OSC 8, ST-terminated): text survives stripAnsi, URL survives tildify, emphasis applies", () => {
  // pi-tui's hyperlink() emits \x1b]8;;URL\x1b\\TEXT\x1b]8;;\x1b\\ on hyperlink-capable
  // terminals. A greedy OSC strip swallowed TEXT (killing path emphasis), and a naive
  // tildify rewrote the home dir inside the URL (breaking the click target).
  const url = `file://${homedir()}/projects/demo/file.ts`;
  const linked = `read \x1b]8;;${url}\x1b\\~/projects/demo/file.ts\x1b]8;;\x1b\\:1-40`;
  assert.equal(stripAnsi(linked), "read ~/projects/demo/file.ts:1-40", "link text must survive stripAnsi");
  assert.ok(tildify(linked).includes(`\x1b]8;;${url}\x1b\\`), "OSC URL must not be tildified");

  const comp = toolComp({ callRendererComponent: { render: () => [linked] } });
  const line = rowOf(comp, 80);
  assert.ok(
    line.includes(`${T.dim}~/projects/demo/\x1b[39m`),
    `path emphasis must apply on hyperlink terminals: ${JSON.stringify(line)}`,
  );
});

test("native invocation drops per-line expand hints and retains continuation text", () => {
  const render = () => ["grep /receipt/ in src (ctrl+o to expand)", "  body line"];
  const comp = toolComp({ toolName: "grep", callRendererComponent: { render } });
  const visible = stripAnsi(rowOf(comp, 80));
  assert.ok(!visible.includes("to expand"), visible);
  assert.ok(visible.includes("grep /receipt/ in src · body line"), visible);
});

test("tool-group spacing: blank before a group, tight within it, connectors skipped", () => {
  const toolA = toolComp();
  const toolB = toolComp({
    args: { path: `${homedir()}/projects/other/file.ts` },
    callRendererComponent: { render: () => ["read ~/projects/other/file.ts"] },
  });
  const toolC = toolComp();
  const visibleAssistantA = assistantBefore([toolA], [{ type: "text", text: "let me look" }]);
  const connector = assistantBefore([toolB]);
  const visibleAssistantC = assistantBefore([toolC], [{ type: "text", text: "let me look again" }]);

  setTracelineChat({ children: [visibleAssistantA, toolA, connector, toolB, visibleAssistantC, toolC] });
  assert.equal(renderTraceRow(toolA, 80)[0] === "", true, "blank after visible assistant content");
  assert.equal(renderTraceRow(toolB, 80)[0] === "", false, "tight through an invisible connector turn");
  assert.equal(renderTraceRow(toolC, 80)[0] === "", true, "new group after visible content");
});

test("thought→action couplet: tight under a collapsed Thinking... line", () => {
  const tool = toolComp();
  const collapsedThinking = assistantBefore([tool], [{ type: "thinking", thinking: "let me check the repo" }], true);
  const thinkingWithProse = assistantBefore(
    [tool],
    [{ type: "thinking", thinking: "hmm" }, { type: "text", text: "Here is what I found." }],
    true,
  );
  setTracelineChat({ children: [collapsedThinking, tool] });
  assert.equal(renderTraceRow(tool, 80)[0] === "", false, "reasoning-only turn reads as this call's thought");
  setTracelineChat({ children: [thinkingWithProse, tool] });
  assert.equal(renderTraceRow(tool, 80)[0] === "", true, "visible prose still opens a new paragraph");
});
