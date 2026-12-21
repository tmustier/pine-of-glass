// A trace row's status (design language §9.2): whether its call succeeded, failed or still
// runs, and the tones its bullet and discriminators wear for it.
import type { ToolRowDataLike } from "../_lib/chat.ts";
import type { Tone } from "../_lib/style.ts";
import { checkFailed } from "./checks.ts";

// Raw tool name exactly as pi reports it (read, edit, bash, mcp/tool names, etc.).
export function toolLabel(name: unknown): string {
  return typeof name === "string" && name.length > 0 ? name : "tool";
}

export type ToolStatus = "success" | "running" | "error";

export function toolStatus(comp: ToolRowDataLike | undefined): ToolStatus {
  if (comp?.result?.isError) return "error";
  if (comp?.result && comp.isPartial !== true) return "success";
  return "running";
}

// A row that exited 0 while its output reports a failed check (§9.2, §9.10.1) wears a
// warning bullet: `npm test | tail -5` returns tail's status, not the tests'.
export function statusTone(comp: ToolRowDataLike | undefined): Tone {
  const status = toolStatus(comp);
  if (status === "error") return "error";
  if (status === "success") return comp && checkFailed(comp) ? "warning" : "success";
  return "running";
}

// Discriminators (verbs, basenames and bash heads) share neutral bold ink (§2/§9.2).
// Status lives in the bullet; only a failed call tints its discriminators.
export function verbTone(comp: ToolRowDataLike | undefined): Tone {
  return toolStatus(comp) === "error" ? "error" : "text";
}
