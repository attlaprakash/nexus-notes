import React from "react";
import {
  CalendarDays,
  FilePlus,
  FileText,
  GitFork,
  LayoutDashboard,
  Search,
  Settings,
  X,
} from "lucide-react";
import { useNexusStore, type PaneId } from "../store/useNexusStore";
import type { WorkspaceTab } from "../types/nexus";
import { CanvasWorkspace } from "./CanvasWorkspace";
import { GraphView } from "./GraphView";
import { MarkdownEditor } from "./MarkdownEditor";
import { SearchPanel } from "./SearchPanel";
import { SettingsView } from "./SettingsView";

interface WorkspacePaneProps {
  pane: PaneId;
}

export const WorkspacePane: React.FC<WorkspacePaneProps> = ({ pane }) => {
  const {
    settings,
    activePane,
    setActivePane,
    setActiveTab,
    closeTab,
    createNote,
    openDailyNote,
    openSpecialTab,
  } = useNexusStore();

  const tabs: WorkspaceTab[] =
    pane === "primary" ? settings.openTabs : settings.secondaryTabs;
  const activeTabId =
    pane === "primary"
      ? settings.activeTabId
      : settings.secondaryActiveTabId;
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null;
  const isFocused = activePane === pane;

  const renderTabIcon = (kind: WorkspaceTab["kind"]) => {
    switch (kind) {
      case "graph":
        return <GitFork className="h-3 w-3 text-indigo-400" />;
      case "canvas":
        return <LayoutDashboard className="h-3 w-3 text-emerald-400" />;
      case "search":
        return <Search className="h-3 w-3 text-sky-400" />;
      case "settings":
        return <Settings className="h-3 w-3 text-amber-400" />;
      default:
        return <FileText className="h-3 w-3 text-indigo-400" />;
    }
  };

  return (
    <div
      onClick={() => setActivePane(pane)}
      className={`flex min-w-0 flex-1 flex-col overflow-hidden ${
        settings.splitPaneEnabled && isFocused
          ? "ring-1 ring-inset ring-[var(--accent)]/40"
          : ""
      }`}
    >
      {/* Tab Bar */}
      <div className="flex h-9 shrink-0 items-center overflow-x-auto border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-1.5 gap-1">
        {tabs.map((tab) => {
          const active = activeTab?.id === tab.id;
          return (
            <div
              key={tab.id}
              onClick={(e) => {
                e.stopPropagation();
                setActiveTab(pane, tab.id);
              }}
              className={`group flex max-w-48 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border-x border-t px-2.5 py-1 text-xs transition ${
                active
                  ? "border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-primary)] font-medium"
                  : "border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-secondary)]"
              }`}
            >
              {renderTabIcon(tab.kind)}
              <span className="truncate">{tab.title}</span>
              <button
                type="button"
                title="Close tab"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(pane, tab.id);
                }}
                className="rounded p-0.5 opacity-60 hover:bg-[var(--bg-tertiary)] hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Active Tab Content */}
      <div className="flex-1 overflow-hidden bg-[var(--bg-primary)]">
        {!activeTab ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)]">
              <FileText className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                No tab is open
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Create a new note, open today&apos;s daily note, or explore the knowledge graph.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const stamp = new Date()
                    .toISOString()
                    .replace(/[:.]/g, "-")
                    .slice(0, 19);
                  createNote(`Note-${stamp}.md`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <FilePlus className="h-3.5 w-3.5" /> Create New Note
              </button>
              <button
                type="button"
                onClick={() => openDailyNote()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs hover:border-[var(--accent)]"
              >
                <CalendarDays className="h-3.5 w-3.5" /> Today&apos;s Daily Note
              </button>
              <button
                type="button"
                onClick={() => openSpecialTab("graph", "Knowledge Graph")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs hover:border-[var(--accent)]"
              >
                <GitFork className="h-3.5 w-3.5" /> Open Graph
              </button>
            </div>
          </div>
        ) : activeTab.kind === "note" && activeTab.path ? (
          <MarkdownEditor path={activeTab.path} />
        ) : activeTab.kind === "canvas" && activeTab.path ? (
          <CanvasWorkspace path={activeTab.path} />
        ) : activeTab.kind === "graph" ? (
          <GraphView />
        ) : activeTab.kind === "search" ? (
          <SearchPanel />
        ) : activeTab.kind === "settings" ? (
          <SettingsView />
        ) : null}
      </div>
    </div>
  );
};
