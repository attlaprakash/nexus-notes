import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { CommandPalette } from "./components/CommandPalette";
import { LeftSidebar } from "./components/LeftSidebar";
import { QuickSwitcher } from "./components/QuickSwitcher";
import { RightSidebar } from "./components/RightSidebar";
import { StatusBar } from "./components/StatusBar";
import { TitleTabsBar } from "./components/TitleTabsBar";
import { WorkspacePane } from "./components/WorkspacePane";
import { BUILTIN_PLUGINS } from "./plugins/pluginSystem";
import { useNexusStore } from "./store/useNexusStore";

function matchesShortcut(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo) return false;
  const parts = combo.split("+").map((p) => p.trim().toLowerCase());
  const needCtrl = parts.includes("ctrl") || parts.includes("cmd");
  const needShift = parts.includes("shift");
  const needAlt = parts.includes("alt");
  const key = parts[parts.length - 1];

  if (needCtrl !== (e.ctrlKey || e.metaKey)) return false;
  if (needShift !== e.shiftKey) return false;
  if (needAlt !== e.altKey) return false;
  return e.key.toLowerCase() === key;
}

export default function App() {
  const {
    loading,
    error,
    toast,
    setToast,
    settings,
    initVault,
    refreshVault,
    setCommandPaletteOpen,
    setQuickSwitcherOpen,
    createNote,
    openDailyNote,
    openSpecialTab,
    cycleEditorMode,
    updateSettings,
    pomodoroRunning,
    tickPomodoro,
  } = useNexusStore();

  useEffect(() => {
    const lastVault = localStorage.getItem("nexus.lastVaultPath") ?? undefined;
    initVault(lastVault);
  }, []);

  // Listen to Rust notify file watcher events
  useEffect(() => {
    const unlistenPromise = listen("vault-changed", () => {
      refreshVault();
    });
    return () => {
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, [refreshVault]);

  // Apply theme, theme preset & accent colors
  useEffect(() => {
    const root = document.documentElement;
    const isLight = settings.theme === "light" || settings.themePreset === "warm-paper";
    root.classList.toggle("light", isLight);
    root.classList.toggle("dark", !isLight);
    root.classList.toggle("theme-deep-moss", settings.themePreset === "deep-moss");
    root.classList.toggle("theme-crimson-noir", settings.themePreset === "crimson-noir");
    root.style.setProperty("--accent", settings.accentColor || "#2E7D5B");
    root.style.setProperty("--crimson", settings.secondaryAccentColor || "#C93B4B");
  }, [settings.theme, settings.themePreset, settings.accentColor, settings.secondaryAccentColor]);

  // Pomodoro tick only while active to avoid unnecessary wakeups when idle
  useEffect(() => {
    if (!pomodoroRunning) return;
    const timer = setInterval(() => {
      tickPomodoro();
    }, 1000);
    return () => clearInterval(timer);
  }, [pomodoroRunning, tickPomodoro]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const kb = settings.keybindings;
      if (matchesShortcut(e, kb.commandPalette)) {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (matchesShortcut(e, kb.quickSwitcher)) {
        e.preventDefault();
        setQuickSwitcherOpen(true);
      } else if (matchesShortcut(e, kb.newNote)) {
        e.preventDefault();
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        createNote(`Note-${stamp}.md`);
      } else if (matchesShortcut(e, kb.dailyNote)) {
        e.preventDefault();
        openDailyNote();
      } else if (matchesShortcut(e, kb.toggleSearch)) {
        e.preventDefault();
        openSpecialTab("search", "Search");
      } else if (matchesShortcut(e, kb.toggleGraph)) {
        e.preventDefault();
        openSpecialTab("graph", "Knowledge Graph");
      } else if (matchesShortcut(e, kb.toggleCalendar)) {
        e.preventDefault();
        openSpecialTab("calendar", "Calendar");
      } else if (matchesShortcut(e, kb.toggleMode)) {
        e.preventDefault();
        cycleEditorMode();
      } else if (matchesShortcut(e, kb.toggleLeftSidebar)) {
        e.preventDefault();
        updateSettings({ leftSidebarOpen: !settings.leftSidebarOpen });
      } else if (matchesShortcut(e, kb.toggleRightSidebar)) {
        e.preventDefault();
        updateSettings({ rightSidebarOpen: !settings.rightSidebarOpen });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settings]);

  const pluginCss = BUILTIN_PLUGINS.filter(
    (p) => settings.enabledPlugins.includes(p.id) && p.cssSnippet
  )
    .map((p) => p.cssSnippet)
    .join("\n");

  if (loading) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[var(--bg-primary)] text-[var(--text-secondary)]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
        <p className="text-xs">Initializing Nexus Notes vault & Tantivy index...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-[var(--bg-primary)] px-6 text-center">
        <p className="text-sm font-semibold text-rose-400">
          Failed to initialize Nexus Vault
        </p>
        <p className="max-w-md text-xs text-[var(--text-secondary)]">{error}</p>
        <button
          type="button"
          onClick={() => initVault()}
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white"
        >
          Retry Default Vault
        </button>
      </div>
    );
  }

  const safeCustomCss = (settings.customCss || "")
    .replace(/<\/style/gi, "")
    .replace(/@import\b/gi, "/* blocked-import */")
    .replace(/expression\s*\(/gi, "/* blocked */(")
    .replace(/javascript\s*:/gi, "/* blocked */:");

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {(pluginCss || safeCustomCss) && (
        <style>{`${pluginCss}\n${safeCustomCss}`}</style>
      )}

      <TitleTabsBar />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        <LeftSidebar />

        <div className="flex min-w-0 flex-1 overflow-hidden">
          <WorkspacePane pane="primary" />
          {settings.splitPaneEnabled && (
            <div className="flex min-w-0 flex-1 border-l border-[var(--border-color)]">
              <WorkspacePane pane="secondary" />
            </div>
          )}
        </div>

        <RightSidebar />
      </main>

      <StatusBar />

      <CommandPalette />
      <QuickSwitcher />

      {toast && (
        <div className="fixed bottom-9 right-4 z-50 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs text-[var(--text-primary)] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
