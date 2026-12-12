// Traceline's family config (design language §6, §9.13, §9.14): the size thresholds,
// the drill shortcut, the ledger reveal policy and the starting view (§9.12), parsed at the boundary. Every field
// is optional because user and project files layer over each other.
import { isJsonObject, positiveNumberValue, stringValue } from "../_lib/boundary.ts";

export type TracelineConfig = {
  sizeWarningChars?: number;
  sizeErrorChars?: number;
  drillKey?: string;
  revealLedgers?: boolean;
  ledgerMaxLines?: number;
  startCompact?: boolean;
};

export function parseTracelineConfig(value: unknown): TracelineConfig {
  if (!isJsonObject(value)) return {};
  const sizeWarningChars = positiveNumberValue(value.sizeWarningChars);
  const sizeErrorChars = positiveNumberValue(value.sizeErrorChars);
  const drillKey = stringValue(value.drillKey);
  const ledgerMaxLines = positiveNumberValue(value.ledgerMaxLines);
  const config: TracelineConfig = {};
  if (sizeWarningChars !== undefined) config.sizeWarningChars = Math.floor(sizeWarningChars);
  if (sizeErrorChars !== undefined) config.sizeErrorChars = Math.floor(sizeErrorChars);
  if (drillKey) config.drillKey = drillKey;
  if (typeof value.revealLedgers === "boolean") config.revealLedgers = value.revealLedgers;
  if (typeof value.startCompact === "boolean") config.startCompact = value.startCompact;
  if (ledgerMaxLines !== undefined) config.ledgerMaxLines = Math.floor(ledgerMaxLines);
  return config;
}
