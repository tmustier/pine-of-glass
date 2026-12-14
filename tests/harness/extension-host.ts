// Hosts an extension through Pi's SDK with a recording UI. See docs/testing.md, "Public interfaces".
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Component, TUI } from "@earendil-works/pi-tui";
import {
  type AgentSession,
  type CreateAgentSessionOptions,
  createAgentSession,
  DefaultResourceLoader,
  type ExtensionFactory,
  type ExtensionUIContext,
  SessionManager,
  type SessionStartEvent,
  SettingsManager,
  type Theme,
} from "@earendil-works/pi-coding-agent";

import type { JsonObject } from "../../extensions/_lib/boundary.ts";

type WidgetFactory = (tui: TUI, theme: Theme) => Component;

// Pi spreads the UI context, so these members must be own properties.
export class RecordedUi {
  readonly notifications: string[] = [];
  readonly statuses = new Map<string, string>();
  readonly widgets = new Map<string, string[] | Component>();
  readonly widgetCalls: string[] = [];
  readonly theme: Theme | undefined;
  readonly tui: Pick<TUI, "requestRender">;

  constructor(theme?: Theme, tui: Pick<TUI, "requestRender"> = { requestRender(): void {} }) {
    this.theme = theme;
    this.tui = tui;
  }

  readonly onTerminalInput: ExtensionUIContext["onTerminalInput"] = () => () => {};

  readonly notify = (text: string): void => {
    this.notifications.push(text);
  };

  readonly setStatus: ExtensionUIContext["setStatus"] = (key, text) => {
    if (text === undefined) this.statuses.delete(key);
    else this.statuses.set(key, text);
  };

  readonly getToolsExpanded = (): boolean => false;
  readonly setToolsExpanded = (_expanded: boolean): void => {};

  readonly setWidget = (key: string, content: string[] | WidgetFactory | undefined): void => {
    this.widgetCalls.push(key);
    if (content === undefined) {
      this.widgets.delete(key);
    } else if (Array.isArray(content)) {
      this.widgets.set(key, content);
    } else {
      // SAFETY: the default host only uses requestRender; seam tests can supply a native TUI.
      this.widgets.set(key, content(this.tui as TUI, this.theme as Theme));
    }
  };

  widgetLines(key: string, width = 80): readonly string[] | undefined {
    const widget = this.widgets.get(key);
    if (widget === undefined) return undefined;
    return Array.isArray(widget) ? widget : widget.render(width);
  }
}

/** A scratch project that owns cwd and HOME until disposed, so every config read stays inside it. */
export class IsolatedProject {
  readonly dir: string;
  readonly home: string;
  readonly #previousCwd = process.cwd();
  readonly #previousHome = process.env.HOME;

  constructor() {
    const root = mkdtempSync(join(tmpdir(), "pine-of-glass-host-"));
    this.dir = join(root, "project");
    this.home = join(root, "home");
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(this.home, { recursive: true });
    process.chdir(this.dir);
    process.env.HOME = this.home;
  }

  writeProjectConfig(name: string, config: JsonObject): void {
    mkdirSync(join(this.dir, ".pi"), { recursive: true });
    writeFileSync(join(this.dir, ".pi", `${name}.json`), JSON.stringify(config));
  }

  /** `~/.pi/agent/<name>.json`; a string is written as is, so a test can write broken JSON. */
  writeUserConfig(name: string, config: JsonObject | string): void {
    mkdirSync(join(this.home, ".pi", "agent"), { recursive: true });
    writeFileSync(join(this.home, ".pi", "agent", `${name}.json`), typeof config === "string" ? config : JSON.stringify(config));
  }

  dispose(): void {
    process.chdir(this.#previousCwd);
    if (this.#previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = this.#previousHome;
    rmSync(dirname(this.dir), { recursive: true, force: true });
  }
}

export type HostedExtension = {
  session: AgentSession;
  ui: RecordedUi;
  /** Ends the session and fails if Pi caught an error from any handler. */
  dispose(): Promise<void>;
};

export async function hostExtension(
  factory: ExtensionFactory | ExtensionFactory[],
  options: {
    project: IsolatedProject;
    ui?: RecordedUi;
    interactive?: boolean;
    /** The UI mode of an interactive session; RPC binds a UI that renders no components. */
    mode?: "tui" | "rpc";
    reason?: SessionStartEvent["reason"];
    model?: CreateAgentSessionOptions["model"];
    thinkingLevel?: CreateAgentSessionOptions["thinkingLevel"];
    /** "builtin" keeps the extension's own tools; the default disables every tool. */
    noTools?: CreateAgentSessionOptions["noTools"];
    /** A pre-populated session to resume, as Pi does from a session file. */
    sessionManager?: SessionManager;
    /** Whether Pi trusts the project, as `/trust` decides; Pi's SDK defaults to trusted. */
    projectTrusted?: boolean;
  },
): Promise<HostedExtension> {
  const { project, interactive = true, mode = "tui", reason = "startup", model, thinkingLevel, noTools = "all" } = options;
  const cwd = project.dir;
  const agentDir = join(project.home, ".pi", "agent");
  const settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: options.projectTrusted ?? true });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, extensionFactories: Array.isArray(factory) ? factory : [factory] });
  await loader.reload();
  const loadErrors = loader.getExtensions().errors;
  assert.equal(loadErrors.length, 0, loadErrors.map((entry) => entry.error).join("\n"));

  const { session } = await createAgentSession({
    cwd,
    agentDir,
    resourceLoader: loader,
    settingsManager,
    sessionManager: options.sessionManager ?? SessionManager.inMemory(cwd),
    model,
    thinkingLevel,
    noTools,
    sessionStartEvent: { type: "session_start", reason },
  });
  const ui = options.ui ?? new RecordedUi();
  const errors: string[] = [];
  const onError = (error: { event: string; error: string }) => errors.push(`${error.event}: ${error.error}`);
  await session.bindExtensions(
    interactive ? { uiContext: ui as unknown as ExtensionUIContext, mode, onError } : { mode: "print", onError },
  );

  return {
    session,
    ui,
    async dispose() {
      try {
        await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
      } finally {
        session.dispose();
      }
      assert.equal(errors.length, 0, `Pi caught extension errors:\n${errors.join("\n")}`);
    },
  };
}
