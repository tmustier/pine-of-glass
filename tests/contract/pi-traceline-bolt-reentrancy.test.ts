// pi-bolt's TranscriptContainer renders its pending rows inside the `children` getter, so a
// row render that reads `chat.children` re-enters rendering until the stack overflows.
// These rows must read the transcript's children through the reentrancy guard.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { AssistantMessageComponent, ToolExecutionComponent, createReadTool, initTheme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import type { AssistantRowPrototypeLike, ToolRowLike } from "../../extensions/_lib/chat.ts";
import type { TraceMousePrototype } from "../../extensions/pi-traceline/click.ts";
import { internals as trace } from "../../extensions/pi-traceline/index.ts";

interface Renderable { render(width: number): string[] }

initTheme(undefined, false);
const tracePrototype = trace as unknown as {
  patchToolRowPrototype(prototype: TraceMousePrototype): void;
  patchAssistantRowPrototype(prototype: AssistantRowPrototypeLike): void;
  resetRenderCache(): void;
};
// SAFETY: Pi's private row classes satisfy Traceline's structural adapter; this contract
// test exercises that seam through the SDK's real components.
tracePrototype.patchToolRowPrototype(ToolExecutionComponent.prototype as unknown as TraceMousePrototype);
tracePrototype.patchAssistantRowPrototype(AssistantMessageComponent.prototype as unknown as AssistantRowPrototypeLike);

let id = 0;
function makeRow(path: string): ToolExecutionComponent {
  // SAFETY: the row's render callbacks need no host; a no-op requestRender is all they touch.
  const comp = new ToolExecutionComponent("read", `bolt-${id++}`, { path }, {}, {
    ...createReadTool("/tmp"),
    name: "read",
    renderCall: () => new Text("read", 0, 0),
    renderResult: () => new Text("done", 0, 0),
  }, { requestRender() {} } as never, "/tmp");
  comp.updateResult({ content: [{ type: "text", text: "done" }], isError: false });
  return comp;
}

// The shape of pi-bolt's TranscriptContainer: `children` calls completeNow(), which renders
// the pending rows before `prefix` is emptied.
class BoltContainer {
  mounted: Renderable[] = [];
  prefix: Array<() => Renderable> = [];
  width = 80;
  depth = 0;
  completeNow() {
    this.depth++;
    if (this.depth > 8) throw new Error(`reentrant completeNow depth ${this.depth}`);
    if (this.prefix.length) {
      const rows = this.prefix.map((make) => make());
      for (const row of rows) row.render(this.width);
      this.mounted.push(...rows);
      this.prefix = [];
    }
    this.depth--;
  }
  get children(): Renderable[] { this.completeNow(); return this.mounted; }
  set children(children: Renderable[]) { this.mounted = children; }
  // SAFETY: the container only ever holds renderable rows.
  addChild(child: unknown) { this.mounted.push(child as Renderable); }
  removeChild(child: unknown) { this.mounted = this.mounted.filter((c) => c !== child); }
  clear() { this.mounted = []; }
}

function assistantRow(): AssistantMessageComponent {
  const row = new AssistantMessageComponent({ content: [] } as never, true);
  return row;
}

afterEach(() => { tracePrototype.resetRenderCache(); trace.setTracelineChat(undefined); });

test("rendering pi-bolt's pending rows inside the children getter does not recurse", () => {
  const container = new BoltContainer();
  const mounted = makeRow("/tmp/a.ts");
  container.mounted.push(assistantRow(), mounted);
  trace.setTracelineChat(container);
  // Resolve the live reasoning state and topology the way a transcript render does.
  mounted.render(80);
  container.prefix.push(() => makeRow("/tmp/b.ts"));
  const children = container.children;
  assert.ok(children.length >= 3);
});

test("a tool row renders while a deferred row is pending", () => {
  const container = new BoltContainer();
  const first = makeRow("/tmp/a.ts");
  container.mounted.push(assistantRow(), first);
  trace.setTracelineChat(container);
  first.render(80);
  container.prefix.push(() => makeRow("/tmp/b.ts"));
  // What the whole-document read does: ask for the children, which renders the pending row.
  for (const row of container.children) {
    if (row instanceof AssistantMessageComponent) continue;
    assert.ok(row.render(80).length > 0);
  }
});

// A row outside the transcript still renders without a container read blowing the stack.
test("componentLocation survives a container whose children render on read", () => {
  const container = new BoltContainer();
  container.mounted.push(assistantRow());
  trace.setTracelineChat(container);
  container.prefix.push(() => makeRow("/tmp/b.ts"));
  const row = makeRow("/tmp/c.ts") as unknown as ToolRowLike;
  assert.doesNotThrow(() => trace.renderTraceRow(row, 80));
});

// While the transcript is still being discovered, its getter renders pending rows: those
// renders have no chat yet and must fall back to Pi's own row.
test("a row rendering before the transcript is discovered keeps Pi's own render", () => {
  trace.setTracelineChat(undefined);
  const row = makeRow("/tmp/f.ts");
  assert.doesNotThrow(() => row.render(80));
});

