// Dated evidence behind each Cachemire retention policy; the generated docs link these.

export const OPENAI_MINIMUM_MINOR = 6;

export const RETENTION_EVIDENCE_SOURCES = {
  "openai-docs": {
    label: "OpenAI prompt caching",
    url: "https://developers.openai.com/api/docs/guides/prompt-caching",
    reviewedOn: "23 September 2026",
    detail: `GPT-5.${OPENAI_MINIMUM_MINOR}+ and GPT-6 minimum eligibility, plus legacy extended retention`,
  },
  "anthropic-docs": {
    label: "Anthropic prompt caching",
    url: "https://platform.claude.com/docs/en/build-with-claude/prompt-caching",
    reviewedOn: "4 August 2026",
    detail: "ephemeral cache TTL contracts",
  },
  "anthropic-ttl-probe": {
    label: "Cachemire Anthropic TTL boundary probe",
    url: "https://github.com/tmustier/pine-of-glass/blob/main/docs/cache-anthropic-ttl-audit-2026-09-26.md",
    reviewedOn: "26 September 2026",
    detail: "live 5-minute and 1-hour entries serve reads until 10s past the TTL, timed from the response start",
  },
  "minimax-docs": {
    label: "MiniMax Anthropic-compatible caching",
    url: "https://platform.minimax.io/docs/api-reference/anthropic-api-compatible-cache.md",
    reviewedOn: "5 August 2026",
    detail: "M2.7 explicit 5-minute cache entries",
  },
  "bedrock-docs": {
    label: "Amazon Bedrock prompt caching",
    url: "https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html",
    reviewedOn: "5 August 2026",
    detail: "Claude cache points, model support and TTLs",
  },
  "groq-docs": {
    label: "Groq prompt caching",
    url: "https://console.groq.com/docs/prompt-caching",
    reviewedOn: "5 August 2026",
    detail: "GPT-OSS cache support and 2-hour inactivity expiry",
  },
  "cerebras-docs": {
    label: "Cerebras prompt caching",
    url: "https://inference-docs.cerebras.ai/capabilities/prompt-caching",
    reviewedOn: "8 September 2026",
    detail: "all-model automatic caching, guaranteed 5-minute TTL and 1-hour maximum",
  },
  "pi-claude-code": { label: "pi-claude-code request rewriting", url: "https://github.com/earendil-works/pi-claude-code/blob/d5b5e04/src/claude-cli.ts",
    reviewedOn: "21 December 2026", detail: "Claude Code requests carry 1-hour `cache_control` breakpoints" },
  "pi-claude-code-fork": { label: "pi-claude-code fork model catalogue", url: "https://github.com/tmustier/pi-claude-code/blob/89cd61f/src/model-catalog.ts",
    reviewedOn: "21 December 2026", detail: "models declare `promptCache` lifetimes of 3600s for both retention tiers" },
  "pi-claude-code-fork-request": { label: "pi-claude-code fork request hook", url: "https://github.com/tmustier/pi-claude-code/blob/354fcd1/src/claude-cli.ts",
    reviewedOn: "25 December 2026", detail: "the fork hands Pi the request it sends to Anthropic, `cache_control` lifetimes included" },
  "installed-pi": {
    label: "Installed Pi request builders and model records",
    url: undefined,
    reviewedOn: "8 September 2026",
    detail: "Pi 0.85.1 provider payloads, native normalized usage and generated model catalogue",
  },
} as const;

export type RetentionEvidenceSourceId = keyof typeof RETENTION_EVIDENCE_SOURCES;
