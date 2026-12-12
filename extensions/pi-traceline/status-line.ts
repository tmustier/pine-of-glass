import { Spacer, Text } from "@earendil-works/pi-tui";
import { stripAnsi } from "../_lib/ansi.ts";

/** Pi's Ctrl+T announcement row. */
export function isThinkingToggleStatus(row: unknown): boolean {
  // Rendering also resolves Pi's lazy ThemedText without reaching into its private builder.
  return row instanceof Text && /^Thinking blocks: (?:hidden|visible)$/.test(stripAnsi(row.render(80).join("\n")).trim());
}

/** Drop Pi's redundant Ctrl+T announcement, preserving other status messages (§9.11). */
export function suppressThinkingToggleStatus(children: unknown[] | undefined): boolean {
  if (!children || !isThinkingToggleStatus(children.at(-1))) return false;
  children.pop();
  if (children.at(-1) instanceof Spacer) children.pop();
  return true;
}
