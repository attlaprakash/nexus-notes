import React, { useEffect, useMemo, useState } from "react";
import { Command } from "lucide-react";
import { BUILTIN_PLUGINS, type NexusCommand } from "../plugins/pluginSystem";
import { useNexusStore } from "../store/useNexusStore";

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    settings,
    updateSettings,
    createNote,
    createCanvasFile,
    renameOrMove,
    openDailyNote,
    openDatabaseTab,
    openSpecialTab,
    toggleSplitPane,
    cycleEditorMode,
    setQuickSwitcherOpen,
    toggleZenMode,
    togglePomodoro,
    pomodoroRunning,
    pomodoroSecondsLeft,
    refreshVault,
    setToast,
  } = useNexusStore();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const commands: NexusCommand[] = useMemo(() => {
    const base: NexusCommand[] = [
      {
        id: "new-note",
        label: "Create New Note",
        shortcut: settings.keybindings.newNote,
        category: "File",
        run: () => {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          createNote(`Note-${stamp}.md`);
        },
      },
      {
        id: "rename-active-file",
        label: "Rename Active Note or Canvas File",
        category: "File",
        run: () => {
          const state = useNexusStore.getState();
          const tabs =
            state.activePane === "primary"
              ? state.settings.openTabs
              : state.settings.secondaryTabs;
          const activeId =
            state.activePane === "primary"
              ? state.settings.activeTabId
              : state.settings.secondaryActiveTabId;
          const tab = tabs.find((t) => t.id === activeId);
          if (!tab?.path || (tab.kind !== "note" && tab.kind !== "canvas")) {
            setToast("Open a note or canvas file first to rename it");
            return;
          }
          const currentName = tab.path.split("/").pop() ?? tab.path;
          const entered = window.prompt("Rename file to:", currentName);
          if (!entered || !entered.trim()) return;
          const trimmed = entered.trim();
          const parts = tab.path.split("/");
          parts.pop();
          const prefix = parts.length > 0 ? `${parts.join("/")}/` : "";
          const ext = tab.kind === "canvas" ? ".canvas" : ".md";
          const withExt = trimmed.toLowerCase().endsWith(ext)
            ? trimmed
            : `${trimmed}${ext}`;
          const nextPath = trimmed.includes("/") ? withExt : `${prefix}${withExt}`;
          if (nextPath !== tab.path) {
            renameOrMove(tab.path, nextPath);
          }
        },
      },
      {
        id: "new-canvas",
        label: "Create New Infinite Canvas",
        category: "Canvas",
        run: () => {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          createCanvasFile(`Canvas-${stamp}.canvas`);
        },
      },
      {
        id: "daily-note",
        label: "Open Today's Daily Note",
        shortcut: settings.keybindings.dailyNote,
        category: "Productivity",
        run: () => openDailyNote(),
      },
      {
        id: "quick-switcher",
        label: "Open Quick Switcher",
        shortcut: settings.keybindings.quickSwitcher,
        category: "Navigation",
        run: () => setQuickSwitcherOpen(true),
      },
      {
        id: "open-home",
        label: "Open Home Hub & Getting Started",
        category: "Navigation",
        run: () => openSpecialTab("home", "Start Here"),
      },
      {
        id: "open-help",
        label: "Open Help Articles & Tutorials",
        category: "Navigation",
        run: () => openSpecialTab("help", "Help & Guides"),
      },
      {
        id: "open-calendar",
        label: "Open Calendar & Events",
        shortcut: settings.keybindings.toggleCalendar,
        category: "Productivity",
        run: () => openSpecialTab("calendar", "Calendar"),
      },
      {
        id: "open-database",
        label: "Open Vault Database (Table / Board / Finance)",
        category: "Productivity",
        run: () => openDatabaseTab(""),
      },
      {
        id: "open-graph",
        label: "Open Global Knowledge Graph",
        shortcut: settings.keybindings.toggleGraph,
        category: "Graph",
        run: () => openSpecialTab("graph", "Knowledge Graph"),
      },
      {
        id: "open-search",
        label: "Open Full-Text Search View",
        shortcut: settings.keybindings.toggleSearch,
        category: "Search",
        run: () => openSpecialTab("search", "Search"),
      },
      {
        id: "open-settings",
        label: "Open Settings & Customization",
        category: "Workspace",
        run: () => openSpecialTab("settings", "Settings"),
      },
      {
        id: "cycle-mode",
        label: "Cycle Editor Mode (Source / Live / Reading)",
        shortcut: settings.keybindings.toggleMode,
        category: "Editor",
        run: () => cycleEditorMode(),
      },
      {
        id: "split-pane",
        label: "Toggle Split Pane",
        category: "Workspace",
        run: () => toggleSplitPane(),
      },
      {
        id: "toggle-theme",
        label: `Switch to ${settings.theme === "dark" ? "Light" : "Dark"} Theme`,
        category: "Appearance",
        run: () =>
          updateSettings({
            theme: settings.theme === "dark" ? "light" : "dark",
          }),
      },
      {
        id: "toggle-left-sidebar",
        label: "Toggle Left Sidebar",
        shortcut: settings.keybindings.toggleLeftSidebar,
        category: "Workspace",
        run: () =>
          updateSettings({ leftSidebarOpen: !settings.leftSidebarOpen }),
      },
      {
        id: "toggle-right-sidebar",
        label: "Toggle Right Sidebar",
        shortcut: settings.keybindings.toggleRightSidebar,
        category: "Workspace",
        run: () =>
          updateSettings({ rightSidebarOpen: !settings.rightSidebarOpen }),
      },
      {
        id: "reindex",
        label: "Refresh & Reindex Vault",
        category: "Vault",
        run: () => refreshVault(),
      },
    ];

    // Append commands from enabled plugins
    for (const plugin of BUILTIN_PLUGINS) {
      if (!settings.enabledPlugins.includes(plugin.id)) continue;
      for (const cmd of plugin.commands ?? []) {
        base.push({
          id: cmd.id,
          label: cmd.label,
          category: "Plugin",
          run: () =>
            cmd.run({
              activeNoteWords: 0,
              activeNoteReadingMinutes: 1,
              activeNoteTitle: null,
              toggleZenMode,
              togglePomodoro,
              pomodoroRunning,
              pomodoroSecondsLeft,
              openCommandPalette: () => setCommandPaletteOpen(true),
              notify: (m) => setToast(m),
            }),
        });
      }
    }

    return base;
  }, [settings, pomodoroRunning, pomodoroSecondsLeft]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery("");
      setSelectedIdx(0);
    }
  }, [commandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  const runSelected = (cmd?: NexusCommand) => {
    const target = cmd ?? filtered[selectedIdx];
    setCommandPaletteOpen(false);
    if (target) target.run();
  };

  return (
    <div
      onClick={() => setCommandPaletteOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-20 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-color)] px-3 py-2.5">
          <Command className="h-4 w-4 text-[var(--accent)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setCommandPaletteOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(i + 1, filtered.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runSelected();
              }
            }}
            placeholder="Type a command..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              No matching commands.
            </div>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onClick={() => runSelected(cmd)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                  idx === selectedIdx
                    ? "bg-[var(--accent)]/20 text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                    {cmd.category}
                  </span>
                  <span>{cmd.label}</span>
                </div>
                {cmd.shortcut && (
                  <kbd className="rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                    {cmd.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
