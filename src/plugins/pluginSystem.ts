export interface NexusCommand {
  id: string;
  label: string;
  shortcut?: string;
  category: string;
  run: () => void | Promise<void>;
}

export interface NexusPluginStatusItem {
  id: string;
  text: string;
  tooltip?: string;
  onClick?: () => void;
}

export interface NexusPluginDefinition {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  commands?: Array<{
    id: string;
    label: string;
    run: (ctx: PluginRuntimeContext) => void;
  }>;
  statusBarText?: (ctx: PluginRuntimeContext) => NexusPluginStatusItem | null;
  cssSnippet?: string;
}

export interface PluginRuntimeContext {
  activeNoteWords: number;
  activeNoteReadingMinutes: number;
  activeNoteTitle: string | null;
  toggleZenMode: () => void;
  togglePomodoro: () => void;
  pomodoroRunning: boolean;
  pomodoroSecondsLeft: number;
  openCommandPalette: () => void;
  notify: (msg: string) => void;
}

export const BUILTIN_PLUGINS: NexusPluginDefinition[] = [
  {
    id: "reading-stats",
    name: "Reading Time & Flow Stats",
    version: "1.0.0",
    author: "Nexus Core",
    description:
      "Displays live estimated reading time and pacing metrics in the bottom status bar.",
    statusBarText: (ctx) => {
      if (!ctx.activeNoteTitle) return null;
      return {
        id: "reading-stats",
        text: `~${ctx.activeNoteReadingMinutes} min read`,
        tooltip: `${ctx.activeNoteWords} words in "${ctx.activeNoteTitle}"`,
      };
    },
  },
  {
    id: "pomodoro-timer",
    name: "Focus Sprint Timer",
    version: "1.0.0",
    author: "Nexus Core",
    description:
      "Built-in 25-minute Pomodoro timer integrated into the status bar and command palette.",
    commands: [
      {
        id: "plugin:toggle-pomodoro",
        label: "Focus Sprint: Start / Pause Timer",
        run: (ctx) => ctx.togglePomodoro(),
      },
    ],
    statusBarText: (ctx) => {
      const m = Math.floor(ctx.pomodoroSecondsLeft / 60)
        .toString()
        .padStart(2, "0");
      const s = (ctx.pomodoroSecondsLeft % 60).toString().padStart(2, "0");
      return {
        id: "pomodoro-timer",
        text: `${ctx.pomodoroRunning ? "●" : "○"} ${m}:${s}`,
        tooltip: "Click to start/pause 25-min focus sprint",
        onClick: () => ctx.togglePomodoro(),
      };
    },
  },
  {
    id: "focus-mode",
    name: "Zen Focus Mode",
    version: "1.0.0",
    author: "Nexus Core",
    description:
      "Distraction-free writing mode that collapses sidebars and dims chrome.",
    commands: [
      {
        id: "plugin:toggle-zen",
        label: "Zen Focus: Toggle Distraction-Free Mode",
        run: (ctx) => ctx.toggleZenMode(),
      },
    ],
  },
  {
    id: "typewriter-contrast",
    name: "High-Contrast Prose",
    version: "1.0.0",
    author: "Nexus Core",
    description:
      "Applies crisp typography spacing and elevated blockquote/callout contrast.",
    cssSnippet: `.nexus-reading blockquote { border-left-width: 4px; background: color-mix(in srgb, var(--accent) 8%, transparent); padding: 0.65rem 1rem; border-radius: 0 6px 6px 0; }`,
  },
];
