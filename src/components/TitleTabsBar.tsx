import React from "react";
import {
  Calendar,
  CalendarDays,
  Columns2,
  Command,
  FilePlus,
  FolderOpen,
  GitFork,
  HelpCircle,
  Home,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useNexusStore } from "../store/useNexusStore";

export const TitleTabsBar: React.FC = () => {
  const {
    stats,
    settings,
    updateSettings,
    createNote,
    openDailyNote,
    openSpecialTab,
    toggleSplitPane,
    setCommandPaletteOpen,
    setQuickSwitcherOpen,
    initVault,
    zenMode,
    toggleZenMode,
  } = useNexusStore();

  const handleChooseVault = async () => {
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Select Nexus Notes Vault Folder",
      });
      if (typeof selected === "string" && selected) {
        await initVault(selected);
      }
    } catch {
      // ignore if cancelled
    }
  };

  return (
    <header className="flex h-11 max-md:h-14 shrink-0 items-center justify-between gap-1.5 overflow-x-auto border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-2 sm:px-3">
      {/* Left controls + Brand */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          title="Toggle Left Sidebar"
          onClick={() =>
            updateSettings({ leftSidebarOpen: !settings.leftSidebarOpen })
          }
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => openSpecialTab("home", "Start Here")}
          className="flex items-center gap-2 rounded-md px-1.5 py-1 transition hover:bg-[var(--bg-tertiary)]"
          title="Open Home Hub & Getting Started"
        >
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-[#2E7D5B] to-[#1D4E39] text-xs font-bold text-white shadow-sm ring-1 ring-[#C93B4B]/40">
            N
          </div>
          <span className="hidden sm:inline text-xs font-semibold tracking-tight text-[var(--text-primary)]">
            Nexus Notes
          </span>
        </button>

        <button
          type="button"
          title="Switch Vault Folder"
          onClick={handleChooseVault}
          className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
        >
          <FolderOpen className="h-3 w-3 text-[#2E7D5B]" />
          <span className="max-w-36 truncate">
            {stats?.vaultName ?? "Vault"}
          </span>
        </button>
      </div>

      {/* Center Navigation & Quick Search */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          title={`Quick Switcher (${settings.keybindings.quickSwitcher})`}
          onClick={() => setQuickSwitcherOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-1 text-xs text-[var(--text-muted)] transition hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
        >
          <Search className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="hidden md:inline">Jump to note or create...</span>
          <span className="md:hidden">Search...</span>
          <kbd className="hidden sm:inline rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
            {settings.keybindings.quickSwitcher}
          </kbd>
        </button>

        <button
          type="button"
          title={`Command Palette (${settings.keybindings.commandPalette})`}
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
        >
          <Command className="h-3 w-3" />
          <span className="hidden lg:inline">Commands</span>
        </button>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          title="Start Here / Home Hub"
          onClick={() => openSpecialTab("home", "Start Here")}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <Home className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="hidden xl:inline">Home</span>
        </button>

        <button
          type="button"
          title="New Note"
          onClick={() => {
            const stamp = new Date()
              .toISOString()
              .replace(/[:.]/g, "-")
              .slice(0, 19);
            createNote(`Note-${stamp}.md`);
          }}
          className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[var(--accent-hover)]"
        >
          <FilePlus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">New Note</span>
        </button>

        <button
          type="button"
          title="Today's Daily Note"
          onClick={() => openDailyNote()}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <CalendarDays className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Open Calendar"
          onClick={() => openSpecialTab("calendar", "Calendar")}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[#C93B4B]"
        >
          <Calendar className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Knowledge Graph"
          onClick={() => openSpecialTab("graph", "Knowledge Graph")}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <GitFork className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Toggle Split Pane"
          onClick={() => toggleSplitPane()}
          className={`rounded-md p-1.5 transition ${
            settings.splitPaneEnabled
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Columns2 className="h-3.5 w-3.5" />
        </button>

        {zenMode && (
          <button
            type="button"
            onClick={toggleZenMode}
            className="rounded-md bg-[#C93B4B]/20 px-2 py-0.5 text-[11px] font-medium text-[#E04F5F]"
          >
            Exit Zen
          </button>
        )}

        <button
          type="button"
          title="Help & Beginner Guides"
          onClick={() => openSpecialTab("help", "Help & Guides")}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--accent)]"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Toggle Dark / Light Theme"
          onClick={() => {
            const nextTheme = settings.theme === "dark" ? "light" : "dark";
            updateSettings({
              theme: nextTheme,
              themePreset:
                nextTheme === "light" ? "warm-paper" : "charcoal-forest",
            });
          }}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          {settings.theme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          title="Settings & Customization"
          onClick={() => openSpecialTab("settings", "Settings")}
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Toggle Right Sidebar"
          onClick={() =>
            updateSettings({ rightSidebarOpen: !settings.rightSidebarOpen })
          }
          className="rounded-md p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <PanelRight className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};
