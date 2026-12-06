import React, { Suspense, lazy } from "react";
import {
  Calendar,
  FileText,
  GitFork,
  HelpCircle,
  Home,
  LayoutDashboard,
  Search,
  Settings,
  Table2,
  X,
} from "lucide-react";
import { useNexusStore, type PaneId } from "../store/useNexusStore";
import type { WorkspaceTab } from "../types/nexus";
import { HomeHub } from "./HomeHub";
import { MarkdownEditor } from "./MarkdownEditor";
import { SearchPanel } from "./SearchPanel";

const CalendarView = lazy(() =>
  import("./CalendarView").then((m) => ({ default: m.CalendarView }))
);
const CanvasWorkspace = lazy(() =>
  import("./CanvasWorkspace").then((m) => ({ default: m.CanvasWorkspace }))
);
const DatabaseView = lazy(() =>
  import("./DatabaseView").then((m) => ({ default: m.DatabaseView }))
);
const GraphView = lazy(() =>
  import("./GraphView").then((m) => ({ default: m.GraphView }))
);
const HelpCenter = lazy(() =>
  import("./HelpCenter").then((m) => ({ default: m.HelpCenter }))
);
const SettingsView = lazy(() =>
  import("./SettingsView").then((m) => ({ default: m.SettingsView }))
);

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
      case "home":
        return <Home className="h-3 w-3 text-[var(--accent)]" />;
      case "help":
        return <HelpCircle className="h-3 w-3 text-[var(--accent)]" />;
      case "calendar":
        return <Calendar className="h-3 w-3 text-[#C93B4B]" />;
      case "database":
        return <Table2 className="h-3 w-3 text-[#3B9B72]" />;
      case "graph":
        return <GitFork className="h-3 w-3 text-[var(--accent)]" />;
      case "canvas":
        return <LayoutDashboard className="h-3 w-3 text-[#3B9B72]" />;
      case "search":
        return <Search className="h-3 w-3 text-[#D49A3A]" />;
      case "settings":
        return <Settings className="h-3 w-3 text-[#D49A3A]" />;
      default:
        return <FileText className="h-3 w-3 text-[var(--accent)]" />;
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
      <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-1.5">
        {tabs.map((tab) => {
          const active = activeTab?.id === tab.id;
          return (
            <div
              key={tab.id}
              onClick={(e) => {
                e.stopPropagation();
                setActiveTab(pane, tab.id);
              }}
              className={`group relative flex max-w-48 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border-x border-t px-2.5 py-1 text-xs transition ${
                active
                  ? "border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-primary)] font-medium"
                  : "border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-secondary)]"
              }`}
            >
              {active && (
                <span className="absolute inset-x-0 top-0 h-0.5 rounded-t bg-[var(--accent)]" />
              )}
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
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
              Loading view...
            </div>
          }
        >
          {!activeTab || activeTab.kind === "home" ? (
            <HomeHub />
          ) : activeTab.kind === "help" ? (
            <HelpCenter />
          ) : activeTab.kind === "calendar" ? (
            <CalendarView />
          ) : activeTab.kind === "database" ? (
            <DatabaseView initialFolder={activeTab.path ?? ""} />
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
        </Suspense>
      </div>
    </div>
  );
};
