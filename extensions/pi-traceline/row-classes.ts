// Pi announces session_start before it draws a resumed transcript, so no row exists yet to
// discover. Patching Pi's exported row classes then means its first frame is already the
// trace; waiting for a live row let Pi paint native rows for a frame. Rows of other classes
// are still adopted by shape when they appear.
import { AssistantMessageComponent, CustomMessageComponent, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { isJsonObject } from "../_lib/boundary.ts";
import type { AssistantRowPrototypeLike, NoticeRowLike } from "../_lib/chat.ts";
import type { TraceMousePrototype } from "./click.ts";
import type { RowMousePrototype } from "./row-mouse.ts";

export interface RowClassPatches {
  tool(proto: TraceMousePrototype): void;
  assistant(proto: AssistantRowPrototypeLike): void;
  notice(proto: RowMousePrototype<NoticeRowLike>): void;
}

export function patchPiRowClasses(patches: RowClassPatches): void {
  const tool: unknown = ToolExecutionComponent.prototype;
  if (isToolRowPrototype(tool)) patches.tool(tool);
  const assistant: unknown = AssistantMessageComponent.prototype;
  if (isAssistantRowPrototype(assistant)) patches.assistant(assistant);
  // Every CustomMessageComponent holds a message with a customType.
  patches.notice(CustomMessageComponent.prototype);
}

// Pi's classes type their methods' arguments; the patches take them as loose prototypes.
function isToolRowPrototype(proto: unknown): proto is TraceMousePrototype {
  return isJsonObject(proto) && [proto.render, proto.handleMouse, proto.setExpanded, proto.updateDisplay]
    .every((method) => typeof method === "function");
}

function isAssistantRowPrototype(proto: unknown): proto is AssistantRowPrototypeLike {
  return isJsonObject(proto) && typeof proto.render === "function" && typeof proto.updateContent === "function";
}
