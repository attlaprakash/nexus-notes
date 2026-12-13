import React, { useState } from "react";
import {
  Bookmark,
  Calendar,
  CalendarDays,
  FileText,
  Folder,
  FolderTree,
  GitFork,
  Hash,
  HelpCircle,
  Home,
  Search,
  Settings,
  Table2,
  Trash2,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import { FileExplorer } from "./FileExplorer";
import { SearchPanel } from "./SearchPanel";

export const LeftSidebar: React.FC = () => {
  const {
    settings,
    leftSidebarView,
    setLeftSidebarView,
    bookmarks,
    tags,
    openNote,
    openCanvas,
    openDailyNote,
    openDatabaseTab,
    openSpecialTab,
    removeBookmark,
    updateSettings,
    zenMode,
  } = useNexusStore();

  const [expandedTag, setExpandedTag] = useState<string | null>(null);
  const [tagNotes, setTagNotes] = useState<string[]>([]);

  if (zenMode || !settings.leftSidebarOpen) return null;

  const handleToggleTag = async (tag: string) => {
    if (expandedTag === tag) {
      setExpandedTag(null);
      setTagNotes([]);
      return;
    }
    setExpandedTag(tag);
    const notes = await nexusApi.getNotesByTag(tag);
    setTagNotes(notes);
  };

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = settings.leftSidebarWidth;

    const onMove = (mv: MouseEvent) => {
      const nextW = Math.max(200, Math.min(480, startW + (mv.clientX - startX)));
      updateSettings({ leftSidebarWidth: nextW });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const ribbonBtn = (
    active: boolean,
    title: string,
    onClick: () => void,
    icon: React.ReactNode
  ) => (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition hover:scale-105 ${
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
          : "text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
      }`}
    >
      {active && (
        <span className="absolute -left-1.5 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[var(--accent)]" />
      )}
      {icon}
    </button>
  );

  return (
    <div className="relative flex h-full shrink-0 border-r border-[var(--border-color)] bg-[var(--bg-secondary)] max-md:fixed max-md:top-14 max-md:bottom-6 max-md:left-0 max-md:z-30 max-md:max-w-[88vw] max-md:shadow-2xl">
      {/* Left Activity Ribbon */}
      <div className="flex w-12 shrink-0 flex-col items-center justify-between gap-2 overflow-y-auto overflow-x-hidden border-r border-[var(--border-color)] bg-[var(--bg-primary)] py-2.5">
        <div className="flex flex-col items-center gap-1.5">
          {ribbonBtn(
            leftSidebarView === "files",
            "Files & Folders",
            () => setLeftSidebarView("files"),
            <FolderTree className="h-4 w-4" />
          )}
          {ribbonBtn(
            leftSidebarView === "search",
            "Full-Text Search",
            () => setLeftSidebarView("search"),
            <Search className="h-4 w-4" />
          )}
          {ribbonBtn(
            leftSidebarView === "bookmarks",
            "Bookmarks",
            () => setLeftSidebarView("bookmarks"),
            <Bookmark className="h-4 w-4" />
          )}
          {ribbonBtn(
            leftSidebarView === "tags",
            "Tags Explorer",
            () => setLeftSidebarView("tags"),
            <Hash className="h-4 w-4" />
          )}

          <div className="my-1.5 w-6 border-t border-[var(--border-color)]" />

          {ribbonBtn(
            false,
            "Home Hub & Getting Started",
            () => openSpecialTab("home", "Start Here"),
            <Home className="h-4 w-4" />
          )}
          {ribbonBtn(
            false,
            "Today's Daily Note",
            () => openDailyNote(),
            <CalendarDays className="h-4 w-4" />
          )}
          {ribbonBtn(
            false,
            "Calendar & Events",
            () => openSpecialTab("calendar", "Calendar"),
            <Calendar className="h-4 w-4 text-[#C93B4B]" />
          )}
          {ribbonBtn(
            false,
            "Vault Database (Table / Board / Finance)",
            () => openDatabaseTab(""),
            <Table2 className="h-4 w-4" />
          )}
          {ribbonBtn(
            false,
            "Knowledge Graph",
            () => openSpecialTab("graph", "Knowledge Graph"),
            <GitFork className="h-4 w-4" />
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          {ribbonBtn(
            false,
            "Help Articles & Tutorials",
            () => openSpecialTab("help", "Help & Guides"),
            <HelpCircle className="h-4 w-4 text-[var(--accent)]" />
          )}
          {ribbonBtn(
            false,
            "Settings & Customization",
            () => openSpecialTab("settings", "Settings"),
            <Settings className="h-4 w-4" />
          )}
        </div>
      </div>

      {/* Active Panel */}
      <div
        style={{ width: `${settings.leftSidebarWidth}px` }}
        className="flex h-full flex-col overflow-hidden"
      >
        {leftSidebarView === "files" && <FileExplorer />}
        {leftSidebarView === "search" && <SearchPanel compact />}

        {leftSidebarView === "bookmarks" && (
          <div className="flex h-full flex-col">
            <div className="border-b border-[var(--border-color)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Bookmarks
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {bookmarks.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-[var(--text-muted)]">
                  No bookmarks yet. Right-click a file or click the star icon in the editor.
                </p>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="group flex items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-[var(--bg-tertiary)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (bm.itemType === "canvas") openCanvas(bm.target);
                        else if (bm.itemType === "note") openNote(bm.target);
                      }}
                      className="flex flex-1 items-center gap-2 truncate text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {bm.itemType === "folder" ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[#D49A3A]" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                      <span className="truncate">{bm.title}</span>
                    </button>
                    <button
                      type="button"
                      title="Remove bookmark"
                      onClick={() => removeBookmark(bm.id)}
                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-[var(--text-muted)] hover:text-[#E04F5F]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {leftSidebarView === "tags" && (
          <div className="flex h-full flex-col">
            <div className="border-b border-[var(--border-color)] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Tags ({tags.length})
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {tags.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-[var(--text-muted)]">
                  No tags found. Add #tags or YAML frontmatter tags in any note.
                </p>
              ) : (
                tags.map((t) => (
                  <div key={t.tag}>
                    <button
                      type="button"
                      onClick={() => handleToggleTag(t.tag)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Hash className="h-3 w-3 text-[var(--accent)]" />
                        <span className="truncate">{t.tag}</span>
                      </span>
                      <span className="rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {t.count}
                      </span>
                    </button>
                    {expandedTag === t.tag && (
                      <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[var(--border-color)] pl-2">
                        {tagNotes.map((np) => (
                          <button
                            key={np}
                            type="button"
                            onClick={() => openNote(np)}
                            className="block w-full truncate rounded px-2 py-1 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            {np.replace(/\.md$/i, "")}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Resize Handle */}
      <div
        onMouseDown={handleResizeMouseDown}
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize transition hover:bg-[var(--accent)]"
      />
    </div>
  );
};
