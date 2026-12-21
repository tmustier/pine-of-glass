// Shared token-estimation heuristics for the pine-of-glass family.
//
// One table of model-family char/token denominators so contextimate's startup
// panel and cachemire's model-switch forecast cannot disagree about how many
// tokens the same bytes are likely to be. Contextimate layers user config on top;
// these numbers are the built-in floor both extensions share.

type ToolNumeratorKind =
  | "anthropic"
  | "openai-cookbook"
  | "openai-responses"
  | "openai-chat"
  | "gemini"
  | "bedrock"
  | "pi-messages";

export type ModelSummary = {
  provider: string;
  id: string;
  api: string;
};

/** The built-in per-family numbers. Contextimate's ResolvedHeuristic extends this
 * with config provenance. */
export type HeuristicNumbers = {
  label: string;
  textDenominator: number;
  sessionDenominator: number;
  toolDenominator: number;
  toolNumerator: ToolNumeratorKind;
};

type TokenizerProfile = Omit<HeuristicNumbers, "toolDenominator" | "toolNumerator">;
type ToolProfile = Pick<HeuristicNumbers, "toolDenominator" | "toolNumerator">;
type BuiltInHeuristic = Partial<HeuristicNumbers> & Pick<HeuristicNumbers, "label">;

// Denominators are validated once, when config is parsed; by the time one reaches a
// count it is a trusted positive number.
export function estimateCharsAsTokens(chars: number, denominator: number): number {
  return Math.ceil(chars / denominator);
}

const CLAUDE_47_PLUS_MODEL = /claude.*(?:4[-.]?[7-9](?=$|[-.:@])|(?:fable|opus|sonnet|haiku)[-.]?5(?=$|[-.:@]))|4[-.]?[7-9](?=$|[-.:@]).*claude/;
const CLAUDE_45_46_MODEL = /claude.*4[-.]?[56]|4[-.]?[56].*claude/;
const KIMI_MODEL = /(?:^|[/@._-])kimi-k(?:2(?:p6|p7-code|[.]5|[.]6|[.]7-code|-(?:0711-preview|0905(?:-preview)?|thinking(?:-turbo)?|turbo-preview|instruct(?:-0905)?))?|3)(?:-(?:fast|highspeed|turbo)|:free)?$/;
const GLM_45_MODEL = /(?:^|[/@._-])glm-4[.](?:5(?:-air|v)?|6(?:v(?:-flash)?)?|7)(?::free)?$/;
const GLM_5_MODEL = /(?:^|[/@._-])glm-(?:4[.]7-flash|5(?:[.](?:1|2)|p2)?)(?:-(?:fast|free)|:free)?$/;
const COMMAND_R_MODEL = /(?:^|[/@._-])command-r(?:-plus)?-08-2024(?::free)?$/;
const NORTH_MINI_CODE_MODEL = /(?:^|[/@._-])north-mini-code(?:-1[.]0|(?:-|:)free)?$/;
const GROK_420_43_MODEL = /(?:^|[/@._-])grok-(?:4[.]20(?:-(?:(?:0309-)?(?:non-)?reasoning|multi-agent(?:-0309)?))?|4[.]3|build-0[.]1)(?::free)?$/;
const GROK_45_MODEL = /(?:^|[/@._-])grok-4[.]5(?::free)?$/;
const GEMINI_2_3_MODEL = /(?:^|[/._-])gemini-(?:2[.]0-flash(?:-lite)?|2[.]5-(?:flash(?:-lite)?|pro|computer-use-preview-10-2025)|3-(?:flash-preview|pro-(?:preview|image))|3[.]1-(?:flash-lite(?:-preview|-image)?|pro-preview(?:-customtools)?)|3[.]5-flash(?:-lite)?|3[.]6-flash)(?::batch)?$/;
const DEEPSEEK_MODEL = /(?:^|[/._-])deepseek-(?:chat-v3(?:-0324|[.]1)|r1(?:-0528)?|v3(?:[.]1(?:-terminus)?|[.]2(?:-exp|-thinking)?|-0324)?|v4-(?:flash(?:-0731)?|pro))(?:-free)?$|(?:^|[.])deepseek[.](?:r1-v1:0|v3-v1:0|v3[.]2)$/;
const QWEN_25_MODEL = /(?:^|[/._-])qwen-?2[.]5-(?:7b|72b)-instruct(?:-turbo)?$/;
const QWEN_3_MODEL = /(?:^|[/._-])qwen-?3-(?:(?:8b|14b|30b(?:-a3b)?|32b|235b(?:-a22b)?)|(?:30b-a3b|235b-a22b)-(?:instruct|thinking)-2507|30b-a3b-fp8|235b-a22b-2507|(?:32b|235b-a22b-2507)-v1:0|next-80b-a3b(?:-(?:instruct|thinking))?|coder-(?:(?:30b-a3b|480b-a35b)(?:-instruct|-v1:0)?|next)|vl-(?:8b|30b-a3b|32b|235b-a22b)(?:-(?:instruct|thinking))?)$/;
const QWEN_35_MODEL = /(?:^|[/._-])qwen3[.]5-(?:9b|27b|35b-a3b|122b-a10b|397b-a17b)$/;

function familyAtLeast(modelId: string, family: string, major: number, minor: number): boolean {
  const versionPattern = `${family}[-.]?(\\d{1,2})(?:[-.](\\d{1,2}))?(?=$|[-.:@])`;
  const version = modelId.toLowerCase().match(new RegExp(versionPattern));
  if (!version) return false;
  const foundMajor = Number(version[1]);
  const foundMinor = Number(version[2] ?? 0);
  return foundMajor > major || (foundMajor === major && foundMinor >= minor);
}

/** Anthropic's default keep-all policy; Pi passes same-model signed blocks back intact. */
export function keepsAllClaudeThinking(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return familyAtLeast(id, "opus", 4, 5)
    || familyAtLeast(id, "sonnet", 4, 6)
    || familyAtLeast(id, "fable", 5, 0)
    || familyAtLeast(id, "mythos", 5, 0)
    || /mythos[-.]?preview/.test(id);
}

/** OpenAI's default all-turns reasoning context starts with the GPT-5.6 family. */
export function keepsAllOpenAIReasoning(modelId: string): boolean {
  return familyAtLeast(modelId, "gpt", 5, 6);
}

const FALLBACK_TOKENIZER: TokenizerProfile = {
  label: "fallback chars/4",
  textDenominator: 4,
  sessionDenominator: 4,
};
const CLAUDE_47_PLUS: TokenizerProfile = {
  label: "Claude 4.7+ heuristic",
  textDenominator: 2.6,
  sessionDenominator: 2.6,
};
const CLAUDE_45_46: TokenizerProfile = {
  label: "Claude 4.5/4.6 heuristic",
  textDenominator: 3.8,
  sessionDenominator: 3.5,
};
const CLAUDE_GENERIC: TokenizerProfile = {
  label: "Anthropic heuristic",
  textDenominator: 3.5,
  sessionDenominator: 3.5,
};
const KIMI: TokenizerProfile = {
  label: "Kimi tokenizer",
  textDenominator: 4.1,
  sessionDenominator: 3.8,
};
const GLM_45: TokenizerProfile = {
  label: "GLM 4.5 tokenizer",
  textDenominator: 4,
  sessionDenominator: 3.9,
};
const GLM_5: TokenizerProfile = {
  label: "GLM 5 tokenizer",
  textDenominator: 4,
  sessionDenominator: 3.9,
};
const COMMAND_R: TokenizerProfile = {
  label: "Command R tokenizer",
  textDenominator: 4,
  sessionDenominator: 3.4,
};
const NORTH_MINI_CODE: TokenizerProfile = {
  label: "North Mini Code tokenizer",
  textDenominator: 4.2,
  sessionDenominator: 3.9,
};
const GROK_420_43: TokenizerProfile = {
  label: "Grok 4.20/4.3 tokenizer",
  textDenominator: 4.2,
  sessionDenominator: 3.9,
};
const GROK_45: TokenizerProfile = {
  label: "Grok 4.5 tokenizer",
  textDenominator: 4.1,
  sessionDenominator: 3.6,
};
const GEMINI_2_3: TokenizerProfile = {
  label: "Gemini 2/3 countTokens",
  textDenominator: 3.9,
  sessionDenominator: 3.4,
};
const DEEPSEEK: TokenizerProfile = {
  label: "DeepSeek tokenizer",
  textDenominator: 4,
  sessionDenominator: 3.6,
};
const QWEN_25_3: TokenizerProfile = {
  label: "Qwen 2.5/3 tokenizer",
  textDenominator: 4,
  sessionDenominator: 3.8,
};
const QWEN_35: TokenizerProfile = {
  label: "Qwen 3.5 tokenizer",
  textDenominator: 3.9,
  sessionDenominator: 3.5,
};

// pi-claude-code (upstream and fork) runs Claude through the Claude Code CLI, which sends
// Anthropic Messages requests with Pi's tools in Anthropic's tool format.
const CLAUDE_CODE_PROVIDER = "claude-code";
const CLAUDE_CODE_API = "claude-code-stream-json";

function isClaudeModel(model: ModelSummary): boolean {
  const provider = model.provider.toLowerCase();
  return provider.includes("anthropic") || provider === CLAUDE_CODE_PROVIDER || model.id.toLowerCase().includes("claude");
}

/** A billed route that replays Claude's thinking under Anthropic's rules. */
export function isClaudeRoute(route: { provider: string; model: string; api: string }): boolean {
  return route.api === "anthropic-messages" || route.api === CLAUDE_CODE_API
    || route.model.toLowerCase().includes("claude");
}

export function builtInHeuristicPatchForModel(model?: ModelSummary): BuiltInHeuristic | undefined {
  if (!model) return undefined;
  const id = model.id.toLowerCase();
  const kimiCoding = model.provider.toLowerCase() === "kimi-coding"
    && /^(?:k3(?:-256k)?|kimi-for-coding(?:-highspeed)?)$/.test(id);
  let tokenizer: TokenizerProfile | undefined;
  if (isClaudeModel(model)) {
    if (CLAUDE_47_PLUS_MODEL.test(id)) tokenizer = CLAUDE_47_PLUS;
    else if (CLAUDE_45_46_MODEL.test(id)) tokenizer = CLAUDE_45_46;
    else tokenizer = CLAUDE_GENERIC;
  } else if (KIMI_MODEL.test(id) || kimiCoding) tokenizer = KIMI;
  else if (GLM_5_MODEL.test(id)) tokenizer = GLM_5;
  else if (GLM_45_MODEL.test(id)) tokenizer = GLM_45;
  else if (COMMAND_R_MODEL.test(id)) tokenizer = COMMAND_R;
  else if (NORTH_MINI_CODE_MODEL.test(id)) tokenizer = NORTH_MINI_CODE;
  else if (GROK_420_43_MODEL.test(id)) tokenizer = GROK_420_43;
  else if (GROK_45_MODEL.test(id)) tokenizer = GROK_45;
  else if (GEMINI_2_3_MODEL.test(id)) tokenizer = GEMINI_2_3;
  else if (DEEPSEEK_MODEL.test(id)) tokenizer = DEEPSEEK;
  else if (QWEN_35_MODEL.test(id)) tokenizer = QWEN_35;
  else if (QWEN_25_MODEL.test(id) || QWEN_3_MODEL.test(id)) tokenizer = QWEN_25_3;
  else if (model.provider.toLowerCase().includes("openai-codex")) {
    tokenizer = { label: "OpenAI-Codex heuristic", textDenominator: 4.4, sessionDenominator: 4 };
  } else if (model.provider.toLowerCase().includes("openai")) {
    tokenizer = { label: "OpenAI Responses heuristic", textDenominator: 4.4, sessionDenominator: 4 };
  } else if (model.provider.toLowerCase().includes("google") || model.id.toLowerCase().includes("gemini")) {
    tokenizer = { label: "Gemini/Vertex heuristic", textDenominator: 4, sessionDenominator: 4 };
  }
  const provider = model.provider.toLowerCase();
  const api = model.api.toLowerCase();
  let tools: ToolProfile | undefined;
  if (provider.includes("openai-codex")) tools = { toolDenominator: 5.5, toolNumerator: "openai-cookbook" };
  else if (api === "anthropic-messages" || api === CLAUDE_CODE_API) {
    let denominator = 4;
    if (isClaudeModel(model)) denominator = CLAUDE_47_PLUS_MODEL.test(model.id.toLowerCase()) ? 2.6 : 3.3;
    tools = { toolDenominator: denominator, toolNumerator: "anthropic" };
  } else if (api === "openai-completions" || api === "mistral-conversations") {
    tools = { toolDenominator: 4, toolNumerator: "openai-chat" };
  } else if (api === "google-generative-ai" || api === "google-vertex") tools = { toolDenominator: 4, toolNumerator: "gemini" };
  else if (api === "bedrock-converse-stream") tools = { toolDenominator: 4, toolNumerator: "bedrock" };
  else if (api === "pi-messages") tools = { toolDenominator: 4, toolNumerator: "pi-messages" };
  else if (api === "openai-responses" || api === "azure-openai-responses") {
    tools = provider.includes("openai")
      ? { toolDenominator: 5.5, toolNumerator: "openai-cookbook" }
      : { toolDenominator: 4, toolNumerator: "openai-responses" };
  }
  if (!tokenizer && !tools) return undefined;
  return { label: tokenizer?.label ?? FALLBACK_TOKENIZER.label, ...tokenizer, ...tools };
}

/** The family fallback when no built-in rule matches and no config overrides. */
export function fallbackHeuristicNumbers(): HeuristicNumbers {
  return {
    ...FALLBACK_TOKENIZER,
    toolDenominator: 4,
    toolNumerator: "openai-responses",
  };
}
