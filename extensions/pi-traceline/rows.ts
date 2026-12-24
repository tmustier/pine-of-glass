// Traceline's row grammar (design language §9): one tool row's lines, the folds a run of
// rows makes, and the block-scoped columns they share. Everything here draws for a surface,
// which says where rows sit and how they may render: index.ts gives the live transcript's,
// render.ts a saved session's. Nothing here reads Pi's chat or theme any other way.
import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { rawIndexAtVisibleIndex, rawIndexBeforeVisibleIndex, stripAnsi, terminalSafe } from "../_lib/ansi.ts";
import {
  isNoticeRow,
  isToolRow,
  type ChatRowLike,
  type ContainerLike,
  resultTextCharCount as rawResultTextCharCount,
  type ToolRowDataLike,
  type ToolRowLike,
} from "../_lib/chat.ts";
import { compactCount } from "../_lib/fmt.ts";
import {
  ELLIPSIS,
  GLYPH,
  SEP,
  SIZE_THRESHOLDS,
  ink,
  middleTruncate,
  rightAlignSuffix,
  sizeTone,
  suffixBodyWidth,
  tildify,
  type SizeThresholds,
  type Tone,
} from "../_lib/style.ts";
import {
  LINE_BREAK_MARK,
  PREAMBLE_MARK,
  bashPreambleRun,
  bashTopLevelSegments,
  loneCdTarget,
  relativizeContextCd,
} from "./bash-preamble.ts";
import { checkFacts } from "./checks.ts";
import { statusTone, toolLabel, toolStatus, verbTone } from "./row-status.ts";
import { failureCell as inkFailureFact, failureFact } from "./failure.ts";
import { fitHeadline, mergeHeadlineFacts, type RecordCellData } from "./headline.ts";
import { fitBashLines, type BashLines } from "./bash-lines.ts";
import { drillRenderKey, drillTracePrefix } from "./drill.ts";
import { resultImageFact as rawResultImageFact } from "./image-fact.ts";
import { isRevealed, ledgerOverride, revealRenderKey, revealedBullet, type LedgerView } from "./click.ts";
import { cachedIntrinsic, objectCacheKey } from "./cache-hooks.ts";
import { composedFactsOf } from "./nested-calls.ts";
import { ledgerEntries, ledgerLines } from "./ledger.ts";
import { composedBody } from "./nested-rows.ts";
import { stripTrailingExpandHint, trimLeadingVisibleWhitespace } from "./native-lines.ts";
import { commonDirSegments, compactReadDisplay, cwdRelativePath, lineRange, readDirKey } from "./path-rows.ts";
import { recordFacts, resultText } from "./records.ts";
import { gistFor } from "./summaries.ts";
import { wrapReadCells } from "./read-fold.ts";
import { TraceRenderCache } from "./render-cache.ts";
import { adjacentReadGroups, combinedResultChars, groupedReadRun, groupedRepetitionRun, readPlan, repetitionPlan } from "./repetition-fold.ts";
import { TraceTopology, chatChildrenOf, isCompactNoticeRow, isEmptyConnector, isCollapsedThinkingRow, isExpandedToolRow } from "./topology.ts";
import { mutationDiffStats as rawMutationDiffStats, type DiffStats } from "./write-diff.ts";
import { captureCallLines } from "./call-capture.ts";
import { summarizeCallLines } from "./call-summary.ts";
import { dimUnstyledSpans, stripSgrBackgrounds, stripSgrForegrounds } from "./sgr.ts";
import type { TracelineConfig } from "./traceline-config.ts";

const BOLD = "\x1b[1m";
const BOLD_OFF = "\x1b[22m";
const TOOL_RAIL = GLYPH.rail;
export const TOOL_BULLET = GLYPH.tool;
const TOOL_INDENT = "  "; // trace blocks nest one gutter under the prose margin (§9.1)
export const TOOL_AFTER_BULLET = " ";
// indent + ▏ + space + › + space — six visible columns; prose owns the margin.
export const TOOL_PREFIX_VISIBLE_WIDTH = TOOL_INDENT.length + 2 + 1 + TOOL_AFTER_BULLET.length;
// The block nests on both sides (§9.1): a 2-column right inset mirrors the left
// gutter, so the suffix column never touches the terminal edge.
const TOOL_RIGHT_MARGIN = 2;

// The ledger is the trace (§9.14): a composed row reveals its ledger by default unless
// it would run past the cap even after folding. Both knobs live in the family config.
const LEDGER_POLICY = { reveal: true, maxLines: 12 }; // agent-default (not a user rule): 2026-10-20

// A fact suffix must carry a fact (design language §9.7): results smaller than one
// line of text render no char suffix — the bullet already says the call completed.
// The floor is block-scoped (§9.7): when the surrounding block's size column is
// live, even a below-floor cell renders — a blank inside a live column is a
// misalignment, not a calm.
const CHAR_SUFFIX_FLOOR = 100;

const MUTATION_VERBS = new Set(["edit", "write"]);

// The block-scoped facts every row's suffix shares: whether the size column is live
// and the block's diff/size column widths. One pass, computed once per rendered row
// and threaded through the suffix builders — deriving each fact independently walked
// the block again for every fact of every row, making a single row render O(block²)
// in diff parses.
type BlockFacts = { sizeColumnLive: boolean; diffColumns: DiffColumns };

// Zero sides are dropped (design language §9.7): `+2 -0` → `+2` — the dimmed zero
// was a half-measure, and every new-file write wore a guaranteed-noise `-0`. But the
// drop is ink-only: within a block the diff cells form two right-aligned columns
// (§9.7) — every cell pads left so units sit under units, and a dropped side
// holds its column as blank space — so each column's right edge and the `·` share one
// x down the block. Without column widths (a lone row), a cell pads to itself and
// renders exactly as before.
type DiffColumns = { plus: number; minus: number; size: number };

// Emphasis for plain file reads, edits, and writes (design language §9.5): dim the
// directory so the basename (which file) stands out, and keep the read :line-range in
// pi's warning/yellow treatment so scoped reads pop. Applied only when the native row
// is a bare `<verb> <path>[:range]`; rows with extra native decoration (resource /
// [skill] labels, inline diff hints) keep pi's own rendering.
const PATH_VERBS = new Set(["read", "edit", "write"]);

// A bash row's lines (§9.8): the record headline and `$ body` on the first, and, when
// `wrap` allows it and fitting by command would starve one, continuation lines at the
// command column, which sits after the headline and the `$ ` so wrapped commands share
// one left edge. Rows with no `$ ` body (pi's rendering changed) dim whole.
type BashRowPlan = BashLines & { commandColumn: number };

// Continuation lines of a wrapped dir fold indent to the directory cell's column
// (the width of the `read ` verb cell), so the file list shares one left edge.
const FOLD_CONT_INDENT = "read ".length;

/** Where trace rows sit and how they may render. */
export interface TraceSurface {
  /** The ink; undefined falls back to basic ANSI (before session_start, in unit tests). */
  theme(): Theme | undefined;
  /** The container whose children the rows are, found if need be. */
  chat(): ContainerLike | undefined;
  /** Forgets a container a row is no longer in, so chat() finds the current one. */
  forgetChat(): void;
  /** Memoised work; a cache nothing activates simply computes. */
  cache: TraceRenderCache;
  /** The chat's blocks and runs, for a render the cache is collecting. */
  topology: TraceTopology;
  /** Whether a long bash row wraps at command boundaries (§9.8). */
  wrap: boolean;
  /** Whether ledgers may open (§9.14): by policy and the reader's clicks, or never. */
  ledgers: boolean;
}

/** The row grammar drawing for SURFACE. */
export function createTraceRows(surface: TraceSurface) {
  const { cache, topology } = surface;

  // --- theme-derived ink (design language §3) --------------------------------------------
  // Before session_start (and in unit tests without a UI), ink falls back to basic ANSI.

  function dim(text: string): string {
    return ink(surface.theme(), "dim", text);
  }

  const resultTextCharCount = cachedIntrinsic(cache, "result-chars", rawResultTextCharCount);
  const resultImageFact = cachedIntrinsic(cache, "image-fact", rawResultImageFact);
  const mutationDiffStats = cachedIntrinsic(cache, "mutation-diff", rawMutationDiffStats);
  // Composed-call facts (§9.14) re-derive whenever the row's result changes: the streamed
  // ledger and a live capture both land through updateResult, which dirties the row.
  const composedFacts = cachedIntrinsic(cache, "composed", composedFactsOf);
  // The failure fact (§9.2.1): why a failed call failed, read from the result it returned.
  const rowFailureFact = cachedIntrinsic(cache, "failure", (row) => {
    if (!row.result?.isError) return undefined;
    const command = row.args?.command;
    return failureFact(toolLabel(row.toolName), resultText(row), typeof command === "string" ? command : undefined);
  });
  // --- one-line rendering ---------------------------------------------------------------

  function verbInk(comp: ToolRowDataLike | undefined, verb: string): string {
    return ink(surface.theme(), verbTone(comp), `${BOLD}${verb}${BOLD_OFF}`);
  }

  // Trace tools and notices share the same nested rail (§9.1).
  function railPrefix(bullet: string): string {
    return `${TOOL_INDENT}${dim(TOOL_RAIL)} ${bullet}${TOOL_AFTER_BULLET}`;
  }

  // Severity thresholds (design language §6): dim while healthy, warning/error when an
  // output balloons. Overridable via the family config convention
  // (~/.pi/agent/pi-traceline.json / <cwd>/.pi/pi-traceline.json).
  let sizeThresholds: SizeThresholds = SIZE_THRESHOLDS;

  let ledgerPolicy = LEDGER_POLICY;

  function configureSizeThresholds(config: TracelineConfig | undefined): void {
    cache.reset();
    const warning = config?.sizeWarningChars ?? SIZE_THRESHOLDS.warning;
    const error = config?.sizeErrorChars ?? SIZE_THRESHOLDS.error;
    sizeThresholds = { warning, error: Math.max(error, warning) };
    ledgerPolicy = { reveal: config?.revealLedgers ?? LEDGER_POLICY.reveal, maxLines: config?.ledgerMaxLines ?? LEDGER_POLICY.maxLines };
  }

  function charSuffix(chars: number | undefined, columnLive = false): string {
    if (chars === undefined) return "";
    if (chars < CHAR_SUFFIX_FLOOR && !columnLive) return "";
    return ink(surface.theme(), sizeTone(chars, sizeThresholds), `${compactCount(chars)} ch`);
  }

  // An edit/write row that carries a filesystem path renders its diff inline on the
  // basename (§9.5), the way a read carries its `:line-range`, not as a right-column
  // fact. Such a row opts out of the block's size and diff columns (§9.7): it shows no
  // size cell (a mutation's result is a confirmation, near-noise) and its suffix stays
  // empty, so the magnitude rides the file it changed.
  function inlineMutationRow(comp: ToolRowDataLike | undefined): boolean {
    if (!MUTATION_VERBS.has(toolLabel(comp?.toolName))) return false;
    const path = comp?.args?.path ?? comp?.args?.file_path;
    return typeof path === "string" && path.length > 0;
  }

  // Scope columns and path emphasis to the contiguous trace block (§9.5/§9.7/§9.8).
  function blockToolRows(comp: ToolRowLike): ToolRowLike[] {
    const chat = cache.active ? surface.chat() : undefined;
    if (chat) return topology.block(chat, comp);
    const found = componentLocation(comp);
    if (!found) return [comp];
    const breaks = (row: unknown) => isToolRow(row) ? row.expanded === true : !isEmptyConnector(row) && !isCompactNoticeRow(row);
    let start = found.index;
    while (start > 0 && !breaks(found.sibs[start - 1])) start--;
    const rows: ToolRowLike[] = [];
    for (let i = start; i < found.sibs.length && !breaks(found.sibs[i]); i++) {
      const row = found.sibs[i];
      if (isToolRow(row)) rows.push(row);
    }
    return rows.length ? rows : [comp];
  }

  function blockFacts(rows: ToolRowLike[]): BlockFacts {
    return cache.memo(rows, `facts:${objectCacheKey(surface.theme())}`, () => {
      for (const row of rows) cache.depend(row);
      // Columns are block-scoped (design language §9.7): the size column lights up for
      // a whole contiguous trace block when any of its completed rows clears the fact
      // floor. An all-tiny block (a `mkdir`/`rm` cleanup run) keeps a clean right edge.
      // Inline-diff mutations (§9.5) carry no right-column fact, so they neither light the
      // size column nor set its width — their magnitude lives on the basename instead.
      const sizeColumnLive = rows.some((c) => {
        if (inlineMutationRow(c)) return false;
        if (composedFacts(c)?.trimmed) return true; // a trimmed output is warning severity (§9.14)
        const chars = resultTextCharCount(c);
        if (chars === undefined) return false;
        // Record rows (§9.10) and failed rows (§9.2.1) suppress their size cell below
        // warning severity, so only a ballooning output lights the column.
        if (recordRow(c) || rowFailureFact(c)) return chars >= sizeThresholds.warning;
        return chars >= CHAR_SUFFIX_FLOOR;
      });
      let plus = 0;
      let minus = 0;
      let size = 0;
      for (const row of rows) {
        if (inlineMutationRow(row)) continue;
        const stats = mutationDiffStats(row);
        if (stats) {
          if (stats.added > 0) plus = Math.max(plus, 1 + String(stats.added).length);
          if (stats.removed > 0) minus = Math.max(minus, 1 + String(stats.removed).length);
        }
        size = Math.max(size, visibleWidth(sizeBerthCell(row, sizeColumnLive)));
      }
      return { sizeColumnLive, diffColumns: { plus, minus, size } };
    });
  }

  // Rows in a block share one body budget (design language §9.8): reserve the block's
  // widest rendered fact suffix — folded read runs count as their single `N calls · size`
  // cell — plus the two-space gap (§9.1), so every truncated row in the block cuts at
  // the same columns and its tail ends flush where the suffix column begins.
  function blockSuffixReserve(rows: ToolRowLike[], facts: BlockFacts, available: number): number {
    return cache.memo(rows, `reserve:${available}:${objectCacheKey(surface.theme())}`, () => {
      facts = cache.active ? blockFacts(rows) : facts;
      let widest = 0;
      const seen = new Set<ToolRowLike[]>();
      for (const row of rows) {
        const read = readRun(row);
        const repeated = read ? undefined : repetitionRun(row);
        const group = read?.rows ?? repeated?.rows;
        if (group && seen.has(group)) continue;
        if (group) seen.add(group);
        const suffix = read
          ? foldedReadSuffix(read.rows, facts)
          : repeated
            ? foldedRepetitionSuffix(repeated.rows, facts, available)
            : toolFactSuffix(row, available, facts);
        widest = Math.max(widest, visibleWidth(suffix));
      }
      return widest > 0 ? widest + 2 : 0;
    });
  }

  function formatMutationDiffStats(
    stats: DiffStats,
    theme = surface.theme(),
    cols?: Pick<DiffColumns, "plus" | "minus">,
  ): string {
    const plusTok = stats.added > 0 ? `+${stats.added}` : "";
    const minusTok = stats.removed > 0 ? `-${stats.removed}` : "";
    const plusW = cols ? cols.plus : plusTok.length;
    const minusW = cols ? cols.minus : minusTok.length;
    const cells: string[] = [];
    if (plusW > 0) cells.push(" ".repeat(plusW - plusTok.length) + (plusTok ? ink(theme, "success", plusTok) : ""));
    if (minusW > 0) cells.push(" ".repeat(minusW - minusTok.length) + (minusTok ? ink(theme, "error", minusTok) : ""));
    return cells.join(" ");
  }

  // --- records of consequence (design language §9.10) -----------------------------------

  function recordCellData(comp: ToolRowDataLike): RecordCellData[] {
    return cache.memo(comp, "records", () => mergeHeadlineFacts(recordFacts(comp), checkFacts(comp)));
  }

  // Only records of consequence suppress the size cell (§9.7); a check row keeps it,
  // because test output is pulled context (§9.10.1).
  function recordRow(comp: ToolRowDataLike): boolean {
    return recordFacts(comp).length > 0;
  }

  // A failed row leads its facts with why (§9.2.1).
  function failureCell(comp: ToolRowDataLike | undefined, available: number): string {
    const fact = rowFailureFact(comp);
    return fact ? inkFailureFact(surface.theme(), fact, available) : "";
  }

  // The row's size-berth cell: a record's or a failed row's suppressed cell (§9.10,
  // §9.2.1), an image what-fact, or the char count; a composed call's `trimmed` fact
  // rides ahead of it (§9.14).
  function sizeBerthCell(comp: ToolRowDataLike, sizeColumnLive: boolean): string {
    const chars = resultTextCharCount(comp);
    let base: string;
    if (recordRow(comp) || rowFailureFact(comp)) {
      // Records and failures suppress confirmation-sized text, even in a live column.
      base = chars !== undefined && chars >= sizeThresholds.warning ? charSuffix(chars) : "";
    } else {
      const image = resultImageFact(comp);
      base = image ? dim(image) : charSuffix(chars, sizeColumnLive);
    }
    if (!composedFacts(comp)?.trimmed) return base;
    const trimmed = ink(surface.theme(), "warning", "trimmed");
    return base ? `${trimmed}${dim(SEP)}${base}` : trimmed;
  }

  function toolFactSuffix(comp: ToolRowLike, available = Number.POSITIVE_INFINITY, facts: BlockFacts = blockFacts(blockToolRows(comp))): string {
    const theme = surface.theme();
    const parts: string[] = [];
    // Inline-diff mutations (§9.5) spend no right-column ink: the diff rides the
    // basename and the confirmation-size cell is dropped, so the suffix stays empty.
    // Record rows (§9.10) headline their facts on the left and suppress the size cell
    // below warning severity.
    const inline = inlineMutationRow(comp);
    const diff = inline ? undefined : mutationDiffStats(comp);
    const chars = inline ? "" : sizeBerthCell(comp, facts.sizeColumnLive);
    const failure = failureCell(comp, available);
    if (failure) parts.push(failure);
    if (diff) {
      // The diff cell right-aligns within the block's sign columns, and the size cell
      // pads left to the block's widest, so each diff column's right edge and the `·`
      // hold one x down the block (§9.7).
      const cols = facts.diffColumns;
      parts.push(formatMutationDiffStats(diff, theme, cols));
      if (chars) parts.push(" ".repeat(Math.max(0, cols.size - visibleWidth(chars))) + chars);
    } else if (chars) {
      parts.push(chars);
    }
    return parts.join(dim(SEP));
  }

  // tildify / middleTruncate / rightAlignSuffix live in _lib/style.ts — traceline's rules,
  // promoted to family rules (design language §5).

  // Flatten every visible bash line with ↵; apply family ink after preamble reclaim.

  function bashInvocationText(comp: ToolRowDataLike | undefined): string | undefined {
    return comp ? cache.memo(comp, "bash-invocation", () => {
      const lines = captureCallLines(comp.callRendererComponent, comp.args);
      if (!lines) return undefined;
      const flattened = lines.map(stripAnsi)
        .filter((line) => line.trim().length > 0)
        .map((line) => line.trim())
        .join(` ${LINE_BREAK_MARK} `);
      // Timeout is boilerplate; the full invocation stays one zoom away (§9.3).
      return flattened ? flattened.replace(/^•\s*/, "").replace(/ \(timeout [^)]*\)\s*$/i, "") : undefined;
    }) : undefined;
  }

  // Rare fallback for tools without a renderCall component.
  function inkedFallbackLine(comp: ToolRowDataLike | undefined): string {
    const verb = toolLabel(comp?.toolName);
    const args = comp?.args ?? {};
    const path = typeof args.path === "string" && args.path.length > 0 ? args.path : undefined;
    const invocation = verb === "read"
      ? `${verb} ${path ?? ""}${lineRange(args)}`
      : `${verb} ${path ?? JSON.stringify(args)}`;
    const body = tildify(invocation.replace(/\s+/g, " ").trim() || verb);
    if (body === verb) return verbInk(comp, verb);
    // Argument text at the one supporting grey (§9.3), matching bash argument ink.
    return body.startsWith(`${verb} `) ? `${verbInk(comp, verb)} ${dim(body.slice(verb.length + 1))}` : dim(body);
  }

  // Dim the boring prefix, not the directory (design language §9.5): the dim zone is
  // the longest of the block's common directory prefix (when at least two meaningful
  // segments deep — a shared bare `/` or `~/` carries no information) and the row's
  // cwd prefix (session-ambient context is boring by default). Everything past it —
  // divergent directories included — is the discriminator. Falls back to the whole
  // directory, i.e. the classic basename-only emphasis.
  function boringPrefix(comp: ToolRowLike, tildePath: string): string {
    const dir = tildePath.slice(0, tildePath.lastIndexOf("/") + 1);
    const candidates: string[] = [];
    const rows = blockToolRows(comp);
    const blockPaths = cache.memo(rows, "paths", () => rows.map((row) => {
      cache.depend(row);
      if (!PATH_VERBS.has(toolLabel(row.toolName))) return undefined;
      const path = row.args?.path ?? row.args?.file_path;
      return typeof path === "string" && path.length > 0 ? cwdRelativePath(row, path) : undefined;
    }).filter((path): path is string => path !== undefined));
    const common = commonDirSegments(blockPaths.length ? blockPaths : [tildePath]);
    // `./` counts like `~` (§9.5): alone it is a trivial root marker, but `./src/`
    // is a meaningful shared prefix. Either way it is always boring on its own.
    if (common.filter((s) => s !== "").length >= 2) {
      const prefix = `${common.join("/")}/`;
      if (tildePath.startsWith(prefix)) candidates.push(prefix);
    }
    if (tildePath.startsWith("./")) candidates.push("./");
    const boring = candidates.sort((a, b) => b.length - a.length)[0];
    return boring !== undefined && boring.length <= dir.length ? boring : dir;
  }

  // The invocation body with family ink applied: bash rows rebuild from plain text, path
  // rows get the dim-directory emphasis, everything else keeps pi's native line with a
  // re-inked verb; tools without a renderer fall back to a plain verb+args line.
  // `bodyBudget` is the width the row's body may use beside its suffix; a compound bash
  // row fits itself to it by command (§9.8), never wrapping here: rowLines owns the
  // wrapped form. Other rows leave the cut to rightAlignSuffix.
  function invocationInk(comp: ToolRowLike, available = Number.POSITIVE_INFINITY, bodyBudget = Number.POSITIVE_INFINITY): string {
    return cache.memo(comp, `invocation:${available}:${bodyBudget}:${objectCacheKey(surface.theme())}`, () => {
      // A composed call states its effects, never its script (§9.14).
      const composed = composedFacts(comp);
      if (composed) {
        // The body budget is the row's share after the block's suffix reserve (§9.8).
        const rows = blockToolRows(comp);
        const facts = blockFacts(rows);
        const budget = available - blockSuffixReserve(rows, facts, available);
        return composedBody(surface.theme(), comp, composed, toolStatus(comp) === "error", budget);
      }
      if (comp.toolName === "bash") return bashInvocationPlan(comp, available, bodyBudget, false).first;
      const native = cache.memo(comp, `native-invocation:${objectCacheKey(surface.theme())}`, () => {
        const captured = captureCallLines(comp.callRendererComponent, comp.args);
        if (!captured) return undefined;
        const verb = toolLabel(comp.toolName);
        const visibleLines = captured.map(stripTrailingExpandHint).filter((line) => stripAnsi(line).trim().length > 0);
        // A path row borrows only Pi's header, not the diff or file preview (§9.5/§9.6).
        const line = summarizeCallLines(PATH_VERBS.has(verb) ? visibleLines.slice(0, 1) : visibleLines);
        if (!line) return undefined;
        const unindented = trimLeadingVisibleWhitespace(stripSgrBackgrounds(line));
        const bullet = stripAnsi(unindented).match(/^•\s*/)?.[0];
        const trimmed = bullet ? unindented.slice(rawIndexAtVisibleIndex(unindented, bullet.length)) : unindented;
        const visible = stripAnsi(trimmed).trimStart();
        const prefixLength = visible.startsWith(verb) ? verb.length : visible.match(/^\S+/)?.[0].length ?? 0;
        let styled = trimmed;
        if (prefixLength > 0) {
          const end = rawIndexBeforeVisibleIndex(trimmed, prefixLength);
          styled = `${verbInk(comp, stripSgrForegrounds(trimmed.slice(0, end)))}${trimmed.slice(end)}`;
        }
        // Demote after re-inking the verb, so its stripped foreground cannot erase dim.
        styled = dimUnstyledSpans(styled, surface.theme());
        if (!PATH_VERBS.has(verb)) return styled;
        const path = comp.args?.path ?? comp.args?.file_path;
        if (typeof path !== "string" || path.length === 0) return styled;
        const tildePath = tildify(path);
        if (!tildePath.includes("/")) return styled;
        const plain = stripAnsi(styled).trim();
        const range = lineRange(comp.args);
        const compact = verb === "read" ? compactReadDisplay(plain, range) : undefined;
        if (compact) {
          const boring = boringPrefix(comp, compact.path);
          const tail = compact.path.slice(boring.length);
          return `${verbInk(comp, verb)} ${dim(`${compact.classification} ${boring}`)}${verbInk(comp, tail)}${ink(surface.theme(), "warning", range)}`;
        }
        const matches = verb === "read"
          ? plain.startsWith(`${verb} ${tildePath}`) || plain.startsWith(`${verb} ${path}`)
          : plain === `${verb} ${tildePath}` || plain === `${verb} ${path}`;
        if (!matches) return styled;
        const shown = cwdRelativePath(comp, path);
        const boring = boringPrefix(comp, shown);
        // The basename protects the read range or mutation diff as its tail (§9.5).
        const stats = verb === "read" ? undefined : mutationDiffStats(comp);
        const qualifier = verb === "read" ? ink(surface.theme(), "warning", range)
          : stats ? ` ${formatMutationDiffStats(stats)}` : "";
        return `${verbInk(comp, verb)} ${dim(boring)}${verbInk(comp, shown.slice(boring.length))}${qualifier}`;
      });
      return native ? tildify(native) : inkedFallbackLine(comp);
    });
  }

  function bashInvocationPlan(comp: ToolRowLike, available: number, bodyBudget: number, wrap: boolean): BashRowPlan {
    return cache.memo(comp, `bash-plan:${available}:${bodyBudget}:${wrap}:${objectCacheKey(surface.theme())}`, () => {
      const plain = bashInvocationText(comp);
      if (plain === undefined) return { first: inkedFallbackLine(comp), continuations: [], overflow: false, commandColumn: 0 };
      const headline = fitHeadline(surface.theme(), recordCellData(comp), available);
      const headlineWidth = headline ? visibleWidth(headline) + 1 : 0;
      let text = bashDisplayLine(comp, plain);
      if (text.startsWith("$ ")) {
        const body = text.slice(2);
        const run = bashPreambleRun(body);
        let folded: string | undefined;
        if (run.firstRealStart !== undefined && run.contextText !== "") {
          // A ⋯ may point through tool rows and invisible connectors, never prose (§9.4).
          let previous: ToolRowLike | undefined;
          const chat = cache.active ? surface.chat() : undefined;
          if (chat) previous = topology.previousBash(chat, comp);
          else {
            const found = componentLocation(comp);
            if (found) {
              for (let j = found.index - 1; j >= 0; j--) {
                const row = found.sibs[j];
                cache.depend(row);
                if (isToolRow(row)) {
                  if (row.toolName === "bash") { previous = row; break; }
                  continue;
                }
                if (!isEmptyConnector(row) && !isCollapsedThinkingRow(row)) break;
              }
            }
          }
          const previousText = previous ? bashInvocationText(previous) : undefined;
          const previousRun = previous && previousText?.startsWith("$ ")
            ? bashPreambleRun(bashDisplayLine(previous, previousText).slice(2)) : undefined;
          if (previousRun?.contextText === run.contextText) {
            folded = `${PREAMBLE_MARK} ${body.slice(run.firstRealStart)}`;
          } else {
            // A lone cd below the previous lone cd folds only the shared directory.
            const target = loneCdTarget(run.contextText);
            const base = previousRun ? loneCdTarget(previousRun.contextText) : undefined;
            if (target && base && base !== "." && target.startsWith(`${base}/`)) {
              const segment = bashTopLevelSegments(body).find((s) => s.text.startsWith("cd") && s.start >= (run.dropStart ?? 0));
              if (segment) {
                const targetStart = segment.start + segment.text.length - target.length;
                folded = `${body.slice(segment.start, targetStart)}${PREAMBLE_MARK}${target.slice(base.length)}${body.slice(segment.start + segment.text.length)}`;
              }
            }
          }
        }
        // Otherwise only leading set hygiene drops; the row keeps its own context.
        text = `$ ${folded ?? (run.dropStart ? body.slice(run.dropStart) : body)}`;
      }
      const commandColumn = headlineWidth + 2;
      const budget = bodyBudget - commandColumn;
      const lines: BashLines = text.startsWith("$ ")
        ? fitBashLines(surface.theme(), verbTone(comp), text.slice(2), budget, wrap ? budget : undefined, recordFacts(comp).flatMap(({ by }) => by))
        : { first: dim(text), continuations: [], overflow: false };
      const body = text.startsWith("$ ") ? `${verbInk(comp, "$")} ${headline ? middleTruncate(lines.first, budget, surface.theme()) : lines.first}` : lines.first;
      return { ...lines, first: headline ? `${headline} ${body}` : body, commandColumn };
    });
  }

  function traceRowAvailable(width: number): number {
    return Math.max(1, width - TOOL_PREFIX_VISIBLE_WIDTH - TOOL_RIGHT_MARGIN);
  }

  function fitTraceLine(prefix: string, body: string, suffix: string, reserve: number, width: number): string {
    const fitted = rightAlignSuffix(body, suffix, traceRowAvailable(width), surface.theme(), reserve);
    return truncateToWidth(`${prefix}${fitted}`, Math.max(1, width), ELLIPSIS);
  }

  function fitTraceRow(comp: ToolRowDataLike | undefined, tone: Tone, body: string, suffix: string, reserve: number, width: number, disclosure?: string): string {
    const key = JSON.stringify(["fit", width, reserve, tone, body, suffix, disclosure, drillRenderKey(comp), objectCacheKey(surface.theme())]);
    const fit = () => {
      const bullet = ink(surface.theme(), tone, disclosure ?? revealedBullet(comp) ?? TOOL_BULLET);
      const prefix = drillTracePrefix(surface.theme(), comp, bullet) ?? railPrefix(bullet);
      return fitTraceLine(prefix, body, suffix, reserve, width);
    };
    return comp ? cache.memo(comp, key, fit) : fit();
  }

  // A composed row with a ledger is an aggregate (§9.14): `▸` folded, `▾` revealed. The
  // reader's click wins; otherwise the ledger shows unless it would run past the cap.
  function ledgerView(comp: ToolRowDataLike): LedgerView | undefined {
    const composed = composedFacts(comp);
    if (!composed || composed.calls.length === 0) return undefined;
    if (!surface.ledgers) return "folded";
    const shown = ledgerOverride(comp) ?? (ledgerPolicy.reveal && ledgerEntries(composed, sizeThresholds.warning).length <= ledgerPolicy.maxLines);
    return shown ? "revealed" : "folded";
  }

  // One row's lines: the bullet line, then a wrapped bash row's continuation lines (§9.8)
  // at the command column, rail-only like a dir fold's (§9.9), then a cut or wrapped
  // command's `≈` gist at the body column, wrapped across the row's width, never cut (§9.15).
  function rowLines(comp: ToolRowLike, width: number): string[] {
    const rows = blockToolRows(comp);
    const facts = blockFacts(rows);
    const available = traceRowAvailable(width);
    const suffix = toolFactSuffix(comp, available, facts);
    const reserve = blockSuffixReserve(rows, facts, available);
    const ledger = ledgerView(comp);
    const bodyBudget = suffixBodyWidth(suffix, available, reserve);
    const bash = toolLabel(comp.toolName) === "bash" && !composedFacts(comp);
    const plan = bash ? bashInvocationPlan(comp, available, bodyBudget, surface.wrap) : undefined;
    const body = plan ? plan.first : invocationInk(comp, available, bodyBudget);
    const disclosure = ledger === "revealed" ? "▾" : ledger === "folded" ? "▸" : undefined;
    const line = fitTraceRow(comp, statusTone(comp), body, suffix, reserve, width, disclosure);
    const command = comp.args?.command;
    const gist = plan?.overflow && typeof command === "string" ? gistFor("command", command, comp.result !== undefined) : undefined;
    if (!plan || (plan.continuations.length === 0 && !gist)) return [line];
    const railed = (column: number, budget: number, text: string) => truncateToWidth(`${TOOL_INDENT}${dim(TOOL_RAIL)}${" ".repeat(TOOL_PREFIX_VISIBLE_WIDTH - TOOL_INDENT.length - 1 + column)}${middleTruncate(text, budget, surface.theme())}`, Math.max(1, width), ELLIPSIS);
    const gistLines = gist ? wrapTextWithAnsi(gist, Math.max(1, available - 2)).map((text, i) => railed(0, available, `${i ? " " : dim("≈")} ${ink(surface.theme(), "muted", text)}`)) : [];
    return [line, ...plan.continuations.map((text) => railed(plan.commandColumn, Math.max(1, bodyBudget - plan.commandColumn), text)), ...gistLines];
  }

  // The tildified `$ …` line with its leading `cd` targets relative to the row's cwd
  // (§9.4), so context keys and the shown text agree across rows.
  function bashDisplayLine(comp: ToolRowDataLike, plain: string): string {
    const line = tildify(plain);
    if (!line.startsWith("$ ")) return line;
    const cwd = typeof comp.cwd === "string" && comp.cwd.length > 0 ? tildify(comp.cwd) : undefined;
    return `$ ${relativizeContextCd(line.slice(2), cwd)}`;
  }

  // Consecutive reads fold into one entity (issue #14, design language §9.9), at two
  // granularities sharing one grammar: reads paging through one file merge their ranges
  // (`read path:1-200,201-400 · 2 calls`), and consecutive reads of sibling files (the
  // same exact directory) fold into a dir row (`read dir/ a.ts, b.ts · 2 calls`) whose
  // shared directory prints once, with adjacent same-file calls merging ranges first.
  // The fold compresses only the boring: an error row never folds (a failed page keeps
  // its own red row) and a file whose combined landed result reaches warning severity
  // keeps its own row (itself a pagination fold when paged); both split the run, so
  // what balloons stays visible in the size column. Runs are broken by anything visible
  // between the reads (prose, a collapsed Thinking… line, another tool), so the fold
  // never reorders what the transcript shows; Ctrl+T's native view restores the
  // individual rows. The folded unit is carried by its first row while the later rows
  // render nothing; a dir fold that overflows the block's body budget wraps at file
  // boundaries onto rail-only continuation lines (§9.9) instead of truncating
  // basenames away.
  // Explicit view choices and failed pages never fold: their own facts must stay visible.
  function foldableReadPath(comp: ToolRowDataLike): string | undefined {
    if (comp.toolName !== "read" || comp.expanded === true || isRevealed(comp) || toolStatus(comp) === "error") return undefined;
    const path = comp.args?.path;
    return typeof path === "string" && path.length > 0 ? path : undefined;
  }

  // The maximal run of consecutive foldable reads sharing comp's directory, walked
  // through invisible connectors in both directions. Every member sees the same run,
  // so the unit segmentation below is consistent whichever row renders first.
  function sameDirReadRows(comp: ToolRowLike): { rows: ToolRowLike[]; index: number } | undefined {
    const path = foldableReadPath(comp);
    if (path === undefined) return undefined;
    const dir = readDirKey(path);
    const found = componentLocation(comp);
    if (!found) return undefined;
    const { sibs, index } = found;
    const inRun = (c: unknown): c is ToolRowLike => {
      if (!isToolRow(c)) return false;
      const p = foldableReadPath(c);
      return p !== undefined && readDirKey(p) === dir;
    };
    const rows: ToolRowLike[] = [comp];
    let selfIndex = 0;
    for (let j = index - 1; j >= 0; j--) {
      const prev = sibs[j];
      cache.depend(prev);
      if (isEmptyConnector(prev)) continue;
      if (!inRun(prev)) break;
      rows.unshift(prev);
      selfIndex++;
    }
    for (let j = index + 1; j < sibs.length; j++) {
      const next = sibs[j];
      cache.depend(next);
      if (isEmptyConnector(next)) continue;
      if (!inRun(next)) break;
      rows.push(next);
    }
    return { rows, index: selfIndex };
  }

  function readRun(comp: ToolRowLike): { rows: ToolRowLike[]; index: number } | undefined {
    if (cache.active) {
      const block = blockToolRows(comp);
      return cache.memo(block, `reads:${revealRenderKey()}`, () => {
        for (const row of block) cache.depend(row);
        return readPlan(block, sizeThresholds.warning, sameDirReadRows);
      }).get(comp);
    }
    const run = sameDirReadRows(comp);
    return run ? groupedReadRun(run, sizeThresholds.warning) : undefined;
  }

  // Reads, mutations, records and images carry facts a generic count cannot preserve.
  function repetitionKey(comp: ToolRowLike): string | undefined {
    if (comp.expanded === true || isRevealed(comp) || toolLabel(comp.toolName) === "read") return undefined;
    if (inlineMutationRow(comp) || recordCellData(comp).length > 0 || resultImageFact(comp) || composedFacts(comp)) return undefined;
    return stripAnsi(invocationInk(comp)).trim() || undefined;
  }

  function repetitionRun(comp: ToolRowLike): { rows: ToolRowLike[]; index: number } | undefined {
    const found = componentLocation(comp);
    if (!found) return undefined;
    const chat = cache.active ? surface.chat() : undefined;
    if (chat) {
      const step = topology.step(chat, comp);
      if (!step) return undefined;
      return cache.memo(step.rows, `repeated:${objectCacheKey(surface.theme())}:${revealRenderKey()}`, () => {
        for (const row of step.rows) cache.depend(row);
        return repetitionPlan(step.rows, repetitionKey);
      }).get(comp);
    }
    return groupedRepetitionRun(comp, found.sibs, repetitionKey);
  }

  function foldedRepetitionLine(rows: ToolRowLike[], width: number): string {
    const carrier = rows[0]!;
    const failed = rows.find((row) => toolStatus(row) === "error");
    const status = failed ? "error" : rows.some((row) => toolStatus(row) === "running") ? "running" : "success";
    const blockRows = blockToolRows(carrier);
    const facts = blockFacts(blockRows);
    const available = traceRowAvailable(width);
    const count = ` ×${rows.length}`;
    const suffix = foldedRepetitionSuffix(rows, facts, available);
    const reserve = blockSuffixReserve(blockRows, facts, available);
    const budget = suffixBodyWidth(suffix, available, reserve) - count.length;
    const body = `${invocationInk(failed ?? carrier, available, budget)}${dim(count)}`;
    return fitTraceRow(carrier, status, body, suffix, reserve, width, "▸");
  }

  // A folded repetition sums its landed sizes; the first failed member lends the fold
  // its failure fact (§9.2.1), so a red `×N` row still says why, and the fact takes the
  // size cell's place below warning severity as it does on a single row.
  function foldedRepetitionSuffix(rows: ToolRowLike[], facts: BlockFacts, available: number): string {
    const failed = rows.find((row) => toolStatus(row) === "error");
    const total = combinedResultChars(rows);
    const size = failed
      ? total !== undefined && total >= sizeThresholds.warning ? charSuffix(total) : ""
      : charSuffix(total, facts.sizeColumnLive);
    const cells = [failureCell(failed, available), size];
    return cells.filter((cell) => cell.length > 0).join(dim(SEP));
  }

  function foldedReadSuffix(rows: ToolRowDataLike[], facts: BlockFacts): string {
    const total = combinedResultChars(rows);
    const calls = `${rows.length} calls`;
    const sizeCell = charSuffix(total, facts.sizeColumnLive);
    return total === undefined || !sizeCell ? dim(calls) : `${dim(`${calls}${SEP}`)}${sizeCell}`;
  }

  function foldedReadLines(rows: ToolRowLike[], width: number): string[] {
    const theme = surface.theme();
    const last = rows[rows.length - 1]!;
    const tone = rows.some((row) => toolStatus(row) === "running") ? "running" : statusTone(last);
    const blockRows = blockToolRows(last);
    const facts = blockFacts(blockRows);
    const available = traceRowAvailable(width);
    const reserve = blockSuffixReserve(blockRows, facts, available);
    // Call count rides the right-aligned suffix (fact order: what · how many · how big),
    // so middle truncation protects the discriminating basename+ranges tail of the body.
    const suffix = foldedReadSuffix(rows, facts);
    const paths = rows.map((row) => String(row?.args?.path ?? ""));

    if (new Set(paths).size === 1) {
      // One paged file: §9.9's original form, and the breakout unit for a ballooned one.
      const path = cwdRelativePath(last, paths[0]!);
      const lastSlash = path.lastIndexOf("/");
      const dir = lastSlash >= 0 ? boringPrefix(last, path) : "";
      const base = path.slice(dir.length);
      const ranges = rows
        .map((row) => lineRange(row?.args).slice(1))
        .filter(Boolean)
        .join(",");
      const body = `${verbInk(last, "read")} ${dim(dir)}${verbInk(last, base)}${ink(theme, "warning", ranges ? `:${ranges}` : "")}`;
      // rows[0] is the carrier: in drill mode the fold is one target and rows[0] renders it.
      return [fitTraceRow(rows[0], tone, body, suffix, reserve, width, "▸")];
    }

    // Sibling files fold into one dir row (§9.9): the shared directory prints once
    // (§9.5's grammar: block-scoped boring prefix dim, divergent dir tail bold), then
    // the basenames follow as a bold list with dim commas, each wearing its own
    // warning `:ranges` with adjacent same-file calls' ranges already merged.
    const shown = cwdRelativePath(last, paths[0]!);
    const dirEnd = shown.lastIndexOf("/") + 1;
    const shownDir = shown.slice(0, dirEnd);
    const boring = dirEnd > 0 ? boringPrefix(last, shown) : "";
    const headInk =
      dirEnd > 0
        ? `${verbInk(last, "read")} ${dim(boring)}${verbInk(last, shownDir.slice(boring.length))}`
        : verbInk(last, "read");

    const cells = adjacentReadGroups(rows).map((group) => {
      const base = group.path.slice(group.path.lastIndexOf("/") + 1);
      const ranges = group.rows
        .map((row) => lineRange(row.args).slice(1))
        .filter(Boolean)
        .join(",");
      const rangeText = ranges ? `:${ranges}` : "";
      return `${verbInk(last, base)}${ink(theme, "warning", rangeText)}`;
    });

    const bodyBudget = Math.max(1, available - Math.max(visibleWidth(suffix) + 2, reserve));
    const contBudget = Math.max(1, bodyBudget - FOLD_CONT_INDENT);
    const [first, ...continuations] = wrapReadCells(theme, headInk, cells, bodyBudget, contBudget);

    // The bullet line carries the suffix (§9.9), so the block's fact column stays
    // aligned against bullets; continuation lines keep the rail but not the bullet.
    const contPrefix = `${TOOL_INDENT}${dim(TOOL_RAIL)}${" ".repeat(TOOL_PREFIX_VISIBLE_WIDTH - TOOL_INDENT.length - 1 + FOLD_CONT_INDENT)}`;
    return [
      fitTraceRow(rows[0], tone, first, suffix, reserve, width, "▸"),
      ...continuations.map((line) => truncateToWidth(`${contPrefix}${middleTruncate(line, contBudget, theme)}`, Math.max(1, width), ELLIPSIS)),
    ];
  }

  function componentLocation(comp: ChatRowLike): { sibs: unknown[]; index: number } | undefined {
    cache.depend(comp);
    const chat = cache.active ? surface.chat() : undefined;
    if (chat) {
      const index = topology.prepare(chat).positions.get(comp);
      if (index !== undefined) return { sibs: chatChildrenOf(chat) ?? [], index };
    }
    let sibs = chatChildrenOf(surface.chat());
    let index = Array.isArray(sibs) ? sibs.indexOf(comp) : -1;
    if (index === -1) {
      surface.forgetChat(); // stale container ref — re-find once
      sibs = chatChildrenOf(surface.chat());
      index = Array.isArray(sibs) ? sibs.indexOf(comp) : -1;
    }
    return Array.isArray(sibs) && index >= 0 ? { sibs, index } : undefined;
  }

  // Compact tools, notices and thinking labels share one block across empty turns.
  function leadingBlank(comp: ChatRowLike): boolean {
    const found = componentLocation(comp);
    if (!found || found.index <= 0) return true;
    const { sibs, index } = found;
    for (let j = index - 1; j >= 0; j--) {
      const prev = sibs[j];
      cache.depend(prev);
      if (isExpandedToolRow(prev)) return true;
      if (isToolRow(prev)) return false;
      if (isNoticeRow(prev)) return prev._expanded;
      if (isEmptyConnector(prev)) continue;
      if (isCollapsedThinkingRow(prev)) return false;
      return true;
    }
    return true;
  }

  function traceRowLines(comp: ToolRowLike, width: number): string[] {
    const read = readRun(comp);
    if (read) {
      if (read.index > 0) return []; // a later call: the unit's first row carries the fold
      const lines = foldedReadLines(read.rows, width);
      return leadingBlank(comp) ? ["", ...lines] : lines;
    }
    const repeated = repetitionRun(comp);
    if (repeated) {
      if (repeated.index > 0) return [];
      const line = foldedRepetitionLine(repeated.rows, width);
      return leadingBlank(comp) ? ["", line] : [line];
    }
    const lines = rowLines(comp, width);
    const composed = composedFacts(comp);
    const ledger = composed && ledgerView(comp) === "revealed" ? ledgerLines(surface.theme(), comp, composed, width, sizeThresholds) : [];
    return leadingBlank(comp) ? ["", ...lines, ...ledger] : [...lines, ...ledger];
  }

  return {
    renderTraceRow: (comp: ToolRowLike, width: number) => traceRowLines(comp, width).map(terminalSafe), // only colour and links (§9)
    rowLines,
    readRun,
    repetitionRun,
    foldedReadLines,
    foldedRepetitionLine,
    ledgerView,
    leadingBlank,
    composedFacts,
    railPrefix,
    fitTraceLine,
    charSuffix,
    configure: configureSizeThresholds,
    thresholds: () => sizeThresholds,
  };
}
