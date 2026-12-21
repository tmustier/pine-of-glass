// Shared ANSI helpers for the pine-of-glass extension family.
// This directory has no index.ts on purpose: pi's extension discovery skips it.

/** Matches one OSC sequence (hyperlink/title). The payload can never contain ESC — ESC
 * starts the ST terminator — so excluding it keeps the match from greedily swallowing
 * the visible text between an ST-terminated OSC 8 open and its close. */
export const OSC_SEQUENCE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** Strip CSI (colors/cursor) and OSC (hyperlink/title) escape sequences. */
export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(OSC_SEQUENCE, "");
}

/** Index of the last char of the escape sequence starting at `i`, or undefined. */
export function ansiEndIndex(line: string, i: number): number | undefined {
  if (line[i] !== "\x1b") return undefined;
  if (line[i + 1] === "[") {
    const end = line.slice(i).search(/[A-Za-z~]/);
    return end >= 0 ? i + end : undefined;
  }
  if (line[i + 1] === "]") {
    const bel = line.indexOf("\x07", i + 2);
    const st = line.indexOf("\x1b\\", i + 2);
    const end = bel === -1 ? st : st === -1 ? bel : Math.min(bel, st);
    return end >= 0 ? end + (line[end] === "\x1b" ? 1 : 0) : undefined;
  }
  return undefined;
}

/** Raw string index of the visible character at visible index `target` (escape-aware). */
export function rawIndexAtVisibleIndex(line: string, target: number): number {
  let visible = 0;
  for (let i = 0; i < line.length; i++) {
    const ansiEnd = ansiEndIndex(line, i);
    if (ansiEnd !== undefined) {
      i = ansiEnd;
      continue;
    }
    if (visible === target) return i;
    visible++;
  }
  return line.length;
}

/** Like rawIndexAtVisibleIndex, but lands *before* any escapes preceding the char. */
export function rawIndexBeforeVisibleIndex(line: string, target: number): number {
  let visible = 0;
  for (let i = 0; i < line.length; i++) {
    if (visible === target) return i;
    const ansiEnd = ansiEndIndex(line, i);
    if (ansiEnd !== undefined) {
      i = ansiEnd;
      continue;
    }
    visible++;
  }
  return line.length;
}

// Session text (tool arguments, results) reaches rows verbatim, and may carry escape
// sequences of its own: a path that retitles the window, output that clears the screen.
// A row needs only colour and links (design language §9).
const SAFE_SEQUENCE = /\x1b\[[0-9;:]*m|\x1b\]8;[^\x00-\x1f\x7f-\x9f]*(?:\x07|\x1b\\)/y;
const CSI_OR_ESC = /\x1b(?:\[[0-?]*[ -/]*[@-~]?|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[P^_X][^\x1b]*(?:\x1b\\)?|[ -/]*[0-~]?)/y;

/** Keep colour (SGR) and links (OSC 8); drop every other escape sequence and control character. */
export function terminalSafe(line: string): string {
  if (!/[\x00-\x1f\x7f-\x9f]/.test(line)) return line;
  let out = "";
  let i = 0;
  while (i < line.length) {
    const code = line.charCodeAt(i);
    if (code === 0x1b) {
      SAFE_SEQUENCE.lastIndex = i;
      const safe = SAFE_SEQUENCE.exec(line);
      if (safe) {
        out += safe[0];
        i += safe[0].length;
        continue;
      }
      CSI_OR_ESC.lastIndex = i;
      i += CSI_OR_ESC.exec(line)?.[0].length || 1;
      continue;
    }
    if (code === 0x09) out += " ";
    else if (code >= 0x20 && (code < 0x7f || code > 0x9f)) out += line[i];
    i++;
  }
  return out;
}

// Pi-tui's image lines (kitty graphics, iTerm2 inline images); older supported Pis do not
// export its isImageLine.
const IMAGE_LINE = /\x1b_G|\x1b\]1337;File=/;

/** terminalSafe for a component's lines, leaving pi-tui's own image lines whole. */
export function terminalSafeLines(lines: string[]): string[] {
  return lines.map((line) => (IMAGE_LINE.test(line) ? line : terminalSafe(line)));
}
