import { stripAnsi } from "../../extensions/_lib/ansi.ts";
import { test } from "node:test";
import assert from "node:assert/strict";

import type { ToolRowLike } from "../../extensions/_lib/chat.ts";
import { compactReadDisplay } from "../../extensions/pi-traceline/path-rows.ts";
import { CODED_THEME, codedInk as ansi, savedTraceRows } from "./runtime-fixtures.ts";

test("compact read labels parse without swallowing the line range", () => {
  assert.deepEqual(compactReadDisplay("read docs docs/extensions.md:1-200", ":1-200"), {
    classification: "docs",
    path: "docs/extensions.md",
  });
  assert.deepEqual(compactReadDisplay("read resource AGENTS.md", ""), {
    classification: "resource",
    path: "AGENTS.md",
  });
  assert.equal(compactReadDisplay("read ~/projects/demo/file.ts:1-200", ":1-200"), undefined);
});

test("compact Pi docs reads keep their label but use ordinary filename ink (§9.5)", () => {
  const comp: ToolRowLike = {
    toolName: "read",
    args: { path: "/opt/pi-coding-agent/docs/extensions.md", offset: 1364, limit: 1400 },
    result: { content: [{ type: "text", text: "x".repeat(1437) }], isError: false },
    isPartial: false,
    render: () => [],
    setExpanded: () => {},
    callRendererComponent: {
      render: () => [
        `${ansi("accent")}\x1b[1mread docs\x1b[22m\x1b[39m ${ansi("accent")}docs/extensions.md\x1b[39m${ansi("warning")}:1364-2763\x1b[39m`,
      ],
    },
  };

  const line = savedTraceRows([comp], 100, { theme: CODED_THEME })[0]![0]!;
  const visible = stripAnsi(line);
  assert.ok(visible.includes("read docs docs/extensions.md:1364-2763"), visible);
  assert.ok(line.includes(`${ansi("dim")}docs docs/\x1b[39m`), "classification and directory must be dim");
  assert.ok(line.includes(`${ansi("text")}\x1b[1mextensions.md\x1b[22m`), "filename must be neutral-bold");
  assert.ok(line.includes(`${ansi("warning")}:1364-2763\x1b[39m`), "line range must stay warning-coloured");
  assert.ok(!line.includes(`${ansi("accent")}docs/extensions.md`), "native accent path must not survive");
});
