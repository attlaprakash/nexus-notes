import React, { useMemo } from "react";
import { BUILTIN_PLUGINS, type PluginRuntimeContext } from "../plugins/pluginSystem";
import { useNexusStore } from "../store/useNexusStore";

export const StatusBar: React.FC = () => {
  const {
    stats,
    settings,
    activePane,
    notesByPath,
    savingPaths,
    pomodoroRunning,
    pomodoroSecondsLeft,
    togglePomodoro,
    toggleZenMode,
    setCommandPaletteOpen,
    setToast,
    cycleEditorMode,
  } = useNexusStore();

  const activeNotePath = useMemo(() => {
    const tabs =
      activePane === "primary" ? settings.openTabs : settings.secondaryTabs;
    const activeId =
      activePane === "primary"
        ? settings.activeTabId
        : settings.secondaryActiveTabId;
    const tab = tabs.find((t) => t.id === activeId);
    return tab?.kind === "note" ? tab.path ?? null : null;
  }, [
    activePane,
    settings.openTabs,
    settings.activeTabId,
    settings.secondaryTabs,
    settings.secondaryActiveTabId,
  ]);

  const activeNote = activeNotePath ? notesByPath[activeNotePath] ?? null : null;
  const isSaving = activeNotePath ? Boolean(savingPaths[activeNotePath]) : false;

  const pluginCtx: PluginRuntimeContext = {
    activeNoteWords: activeNote?.wordCount ?? 0,
    activeNoteReadingMinutes: activeNote?.readingTimeMinutes ?? 1,
    activeNoteTitle: activeNote?.title ?? null,
    toggleZenMode,
    togglePomodoro,
    pomodoroRunning,
    pomodoroSecondsLeft,
    openCommandPalette: () => setCommandPaletteOpen(true),
    notify: (msg) => setToast(msg),
  };

  const pluginStatusItems = BUILTIN_PLUGINS.filter((p) =>
    settings.enabledPlugins.includes(p.id)
  )
    .map((p) => p.statusBarText?.(pluginCtx) ?? null)
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 text-[11px] text-[var(--text-muted)] select-none">
      <div className="flex items-center gap-3">
        <span className="font-medium text-[var(--text-secondary)]">
          {stats?.vaultName ?? "Nexus Vault"}
        </span>
        <span>
          {stats?.noteCount ?? 0} notes · {stats?.linkCount ?? 0} links ·{" "}
          {stats?.tagCount ?? 0} tags
        </span>
        {activeNotePath && (
          <span className="text-[var(--text-secondary)]">
            {isSaving ? "Syncing..." : "Synced"}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        {pluginStatusItems.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.tooltip}
            onClick={item.onClick}
            className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            {item.text}
          </button>
        ))}

        {activeNote && (
          <>
            <span>{activeNote.backlinks.length} backlinks</span>
            <span>{activeNote.wordCount} words</span>
            <span>{activeNote.charCount} chars</span>
            <button
              type="button"
              onClick={cycleEditorMode}
              className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 uppercase text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {settings.editorMode}
            </button>
          </>
        )}
      </div>
    </footer>
  );
};
