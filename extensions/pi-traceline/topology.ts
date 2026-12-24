import { isAssistantRow, isNoticeRow, isToolRow, type ContainerLike, type AssistantRowLike, type ToolRowDataLike, type ToolRowLike } from "../_lib/chat.ts";
import { isJsonObject } from "../_lib/boundary.ts";
import type { TraceRenderCache } from "./render-cache.ts";

export function isExpandedToolRow(row: unknown): boolean { return isToolRow(row) && row.expanded === true; }

/** A notice at z0 is a block member (§9.16): it neither breaks the rail nor the block's columns. */
export function isCompactNoticeRow(row: unknown): boolean { return isNoticeRow(row) && !row._expanded; }

export function isEmptyConnector(row: unknown): boolean {
  if (!isAssistantRow(row)) return false;
  const content = row.lastMessage?.content;
  if (!Array.isArray(content)) return true;
  return !content.some((block: unknown) => {
    return isJsonObject(block) && (
      (block.type === "text" && typeof block.text === "string" && block.text.trim()) ||
      (block.type === "thinking" && typeof block.thinking === "string" && block.thinking.trim())
    );
  });
}

export function isCollapsedThinkingRow(row: unknown): boolean {
  if (!isAssistantRow(row) || row.hideThinkingBlock !== true) return false;
  const content = row.lastMessage?.content;
  if (!Array.isArray(content)) return false;
  let hasThinking = false;
  for (const block of content) {
    if (block?.type === "text" && block.text?.trim()) return false;
    if (block?.type === "thinking" && block.thinking?.trim()) hasThinking = true;
  }
  return hasThinking;
}

type Step = { assistant: object; rows: ToolRowLike[] };
type BashLink = { previous: ToolRowLike | undefined };
type Index = {
  source: unknown[]; length: number; dirty: boolean;
  lastAssistant?: AssistantRowLike;
  bashLinks: Map<ToolRowDataLike, BashLink>;
  positions: Map<unknown, number>; blocks: Map<ToolRowLike, ToolRowLike[]>; steps: Map<ToolRowLike, Step>;
};

/** Cheap topology is rebuilt once per membership change, never once per rendered row.
 * Unchanged group arrays retain identity so their cached plans survive tail appends.
 */
export class TraceTopology {
  private indexes = new WeakMap<ContainerLike, Index>();
  private preparing = new WeakSet<ContainerLike>();
  private cache: TraceRenderCache;
  constructor(cache: TraceRenderCache) { this.cache = cache; }

  changed(chat: ContainerLike): void {
    const index = this.indexes.get(chat);
    if (index) index.dirty = true;
  }

  prepare(chat: ContainerLike): Index {
    const old = this.indexes.get(chat);
    // pi-bolt's TranscriptContainer renders pending rows inside its `children`
    // getter, which re-enters row rendering and this method. Return the last
    // built index on re-entry instead of recursing.
    if (this.preparing.has(chat)) return old ?? emptyIndex();
    const children = chatChildrenOf(chat) ?? [];
    if (old && !old.dirty && old.source === children && old.length === children.length) return old;
    this.preparing.add(chat);
    const next: Index = { source: children, length: children.length, dirty: false,
      positions: new Map(), blocks: new Map(), steps: new Map(), bashLinks: new Map() };
    const groups: ToolRowLike[][] = [];
    let block: ToolRowLike[] = [];
    const byId = new Map<string, ToolRowLike>();
    const assistants: AssistantRowLike[] = [];
    let previousBash: ToolRowLike | undefined;
    for (let i = 0; i < children.length; i++) {
      const row = children[i];
      next.positions.set(row, i);
      if (isToolRow(row)) {
        const previousLink = old?.bashLinks.get(row);
        next.bashLinks.set(row, previousLink && previousLink.previous === previousBash ? previousLink : { previous: previousBash });
        if (row.toolName === "bash") previousBash = row;
        if (typeof row.toolCallId === "string") byId.set(row.toolCallId, row);
        if (row.expanded === true) { if (block.length) groups.push(block); block = []; }
        else block.push(row);
      } else {
        const empty = isEmptyConnector(row) || isCompactNoticeRow(row);
        if (!empty && !isCollapsedThinkingRow(row)) previousBash = undefined;
        if (isAssistantRow(row)) { assistants.push(row); next.lastAssistant = row; }
        if (!empty) { if (block.length) groups.push(block); block = []; }
      }
    }
    if (block.length) groups.push(block);
    const retained = new Set<object>(next.bashLinks.values());
    for (const rows of groups) {
      const previous = old?.blocks.get(rows[0]!);
      const stable = previous && equalRows(previous, rows) ? previous : rows;
      retained.add(stable);
      for (const row of stable) next.blocks.set(row, stable);
    }
    for (const assistant of assistants) {
      const content = assistant.lastMessage?.content;
      if (!Array.isArray(content)) continue;
      const rows: ToolRowLike[] = [];
      for (const item of content) {
        if (item?.type === "toolCall" && typeof item.id === "string") {
          const row = byId.get(item.id);
          if (row) rows.push(row);
        }
      }
      rows.sort((a, b) => next.positions.get(a)! - next.positions.get(b)!);
      if (!rows.length) continue;
      const previous = old?.steps.get(rows[0]!);
      const step = previous?.assistant === assistant && equalRows(previous.rows, rows)
        ? previous : { assistant, rows };
      retained.add(step.rows);
      for (const row of rows) next.steps.set(row, step);
    }
    if (old) {
      for (const token of new Set<object>([...old.bashLinks.values(), ...old.blocks.values(), ...[...old.steps.values()].map((step) => step.rows)])) {
        if (!retained.has(token)) this.cache.dirty(token);
      }
    }
    this.preparing.delete(chat);
    this.indexes.set(chat, next);
    return next;
  }

  block(chat: ContainerLike, row: ToolRowLike): ToolRowLike[] {
    const rows = this.prepare(chat).blocks.get(row) ?? [row];
    this.cache.depend(rows);
    return rows;
  }

  previousBash(chat: ContainerLike, row: ToolRowDataLike): ToolRowLike | undefined {
    const link = this.prepare(chat).bashLinks.get(row);
    if (link) { this.cache.depend(link); this.cache.depend(link.previous); }
    return link?.previous;
  }

  step(chat: ContainerLike, row: ToolRowLike): Step | undefined {
    const step = this.prepare(chat).steps.get(row);
    if (step) { this.cache.depend(step.rows); this.cache.depend(step.assistant); }
    return step;
  }
}

function equalRows(a: ToolRowLike[], b: ToolRowLike[]): boolean {
  return a.length === b.length && a.every((row, index) => row === b[index]);
}

function emptyIndex(): Index {
  return { source: [], length: 0, dirty: false, positions: new Map(), blocks: new Map(), steps: new Map(), bashLinks: new Map() };
}

// pi-bolt's TranscriptContainer renders its pending rows inside the `children` getter, so a
// read of `.children` while a row renders re-enters row rendering and the reader, recursing
// until the stack overflows. Every read of a transcript container's children goes through
// here: on re-entry the last snapshot answers instead of calling the getter again.
let childReadDepth = 0;
let childSnapshots = new WeakMap<object, unknown[]>();

export function chatChildrenOf(chat: { children: unknown[] } | undefined): unknown[] | undefined {
  if (!chat) return undefined;
  if (childReadDepth > 0) return childSnapshots.get(chat);
  childReadDepth++;
  try {
    const children = chat.children;
    childSnapshots.set(chat, children);
    return children;
  } finally {
    childReadDepth--;
  }
}

/** Drops the snapshots when the container is forgotten, so its reads start over. */
export function resetChatChildren(): void {
  childSnapshots = new WeakMap();
}

// Discovery walks the transcript tree by reading `.children`, which on pi-bolt renders
// pending rows: such a render re-enters discovery. While one discovery runs, a re-entrant
// call takes the last resolved snapshot instead of walking the tree again.
let discoveryDepth = 0;
let lastDiscovered: unknown[] | undefined;
export function guardedChatChildren(load: () => unknown[] | undefined): unknown[] | undefined {
  if (discoveryDepth > 0) return lastDiscovered;
  discoveryDepth++;
  try {
    lastDiscovered = load();
    return lastDiscovered;
  } finally {
    discoveryDepth--;
  }
}

// Follow Pi's live reasoning state; use native rendering until an assistant exists.
// A render re-entered from a `children` getter keeps the last resolved answer.
export function createThinkingVisibility(
  discover: () => void,
  chatOf: () => ContainerLike | undefined,
  topology: TraceTopology,
): () => boolean {
  let depth = 0;
  let last = false;
  return () => {
    if (depth > 0) return last;
    depth++;
    try {
      discover();
      const chat = chatOf();
      last = chat ? topology.prepare(chat).lastAssistant?.hideThinkingBlock ?? false : false;
      return last;
    } finally {
      depth--;
    }
  };
}
