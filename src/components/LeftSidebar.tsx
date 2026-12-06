import React, { useState } from "react";
import {
  Bookmark,
  CalendarDays,
  FileText,
  Folder,
  FolderTree,
  GitFork,
  Hash,
  Search,
  Settings,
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

  return (
    <div className="relative flex h-full shrink-0 border-r border-[var(--border-color)] bg-[var(--bg-secondary)]">
      {/* Left Ribbon */}
      <div className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-[var(--border-color)] bg-[var(--bg-primary)] py-2">
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            title="File Explorer"
            onClick={() => setLeftSidebarView("files")}
            className={`rounded-md p-2 transition ${
              leftSidebarView === "files"
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <FolderTree className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Search Notes"
            onClick={() => setLeftSidebarView("search")}
            className={`rounded-md p-2 transition ${
              leftSidebarView === "search"
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Bookmarks"
            onClick={() => setLeftSidebarView("bookmarks")}
            className={`rounded-md p-2 transition ${
              leftSidebarView === "bookmarks"
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Bookmark className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Tags"
            onClick={() => setLeftSidebarView("tags")}
            className={`rounded-md p-2 transition ${
              leftSidebarView === "tags"
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Hash className="h-4 w-4" />
          </button>

          <div className="my-1 w-5 border-t border-[var(--border-color)]" />

          <button
            type="button"
            title="Open Today's Daily Note"
            onClick={() => openDailyNote()}
            className="rounded-md p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <CalendarDays className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Open Global Knowledge Graph"
            onClick={() => openSpecialTab("graph", "Knowledge Graph")}
            className="rounded-md p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <GitFork className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          title="Settings"
          onClick={() => openSpecialTab("settings", "Settings")}
          className="rounded-md p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-4 w-4" />
        </button>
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
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      )}
                      <span className="truncate">{bm.title}</span>
                    </button>
                    <button
                      type="button"
                      title="Remove bookmark"
                      onClick={() => removeBookmark(bm.id)}
                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-[var(--text-muted)] hover:text-rose-400"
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
