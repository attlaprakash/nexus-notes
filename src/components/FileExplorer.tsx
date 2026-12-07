import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Search,
  Star,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";
import { useNexusStore } from "../store/useNexusStore";
import { nexusApi } from "../services/tauriClient";
import type { FileEntry } from "../types/nexus";

interface ContextMenuState {
  x: number;
  y: number;
  entry: FileEntry;
}

export const FileExplorer: React.FC = () => {
  const {
    fileTree,
    settings,
    expandedFolders,
    toggleFolderExpanded,
    setFolderExpanded,
    openNote,
    openCanvas,
    openDatabaseTab,
    createNote,
    createFolder,
    createCanvasFile,
    renameOrMove,
    deleteItem,
    duplicateNote,
    addBookmark,
    updateSettings,
    refreshVault,
    setToast,
  } = useNexusStore();

  const [filterText, setFilterText] = useState("");
  const [creatingIn, setCreatingIn] = useState<{
    parent: string;
    kind: "note" | "folder" | "canvas";
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  useEffect(() => {
    const el = listContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    setViewportHeight(el.clientHeight || 600);
    const ro = new ResizeObserver(() => {
      setViewportHeight(el.clientHeight || 600);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeNotePath = useMemo(() => {
    const activeId = settings.activeTabId;
    const tab = settings.openTabs.find((t) => t.id === activeId);
    return tab?.path ?? null;
  }, [settings.activeTabId, settings.openTabs]);

  const filteredTree = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return fileTree;

    const filterEntries = (items: FileEntry[]): FileEntry[] => {
      const out: FileEntry[] = [];
      for (const item of items) {
        if (item.isDir) {
          const kids = filterEntries(item.children);
          if (kids.length > 0 || item.name.toLowerCase().includes(q)) {
            out.push({ ...item, children: kids });
          }
        } else if (item.name.toLowerCase().includes(q)) {
          out.push(item);
        }
      }
      return out;
    };
    return filterEntries(fileTree);
  }, [fileTree, filterText]);

  const flatRows = useMemo(() => {
    const out: Array<{ entry: FileEntry; depth: number }> = [];
    const walk = (items: FileEntry[], depth: number) => {
      for (const item of items) {
        out.push({ entry: item, depth });
        if (item.isDir && (expandedFolders[item.path] || Boolean(filterText.trim()))) {
          walk(item.children, depth + 1);
        }
      }
    };
    walk(filteredTree, 0);
    return out;
  }, [filteredTree, expandedFolders, filterText]);

  const useVirtualTree =
    flatRows.length > 120 && creatingIn === null && renamingPath === null;
  const ROW_HEIGHT = 28;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingIn) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreatingIn(null);
      return;
    }
    const target = creatingIn.parent ? `${creatingIn.parent}/${trimmed}` : trimmed;
    if (creatingIn.kind === "folder") {
      await createFolder(target);
    } else if (creatingIn.kind === "canvas") {
      await createCanvasFile(target);
    } else {
      await createNote(target);
    }
    if (creatingIn.parent) {
      setFolderExpanded(creatingIn.parent, true);
    }
    setCreatingIn(null);
    setNewName("");
  };

  const handleRenameSubmit = async (e: React.FormEvent, entry: FileEntry) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    setRenamingPath(null);
    if (!trimmed || trimmed === entry.name) return;
    const parent = entry.path.includes("/")
      ? entry.path.slice(0, entry.path.lastIndexOf("/"))
      : "";
    const newPath = parent ? `${parent}/${trimmed}` : trimmed;
    await renameOrMove(entry.path, newPath);
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const payload: Array<[string, string]> = [];
    for (const file of Array.from(files)) {
      if (file.name.endsWith(".md") || file.name.endsWith(".txt")) {
        const text = await file.text();
        payload.push([file.name.replace(/\.txt$/i, ".md"), text]);
      }
    }
    if (payload.length > 0) {
      const imported = await nexusApi.importMarkdownFiles(payload);
      await refreshVault();
      setToast(`Imported ${imported.length} note(s)`);
      if (imported[0]) await openNote(imported[0]);
    }
    e.target.value = "";
  };

  const handleDropOnFolder = async (targetFolder: string) => {
    setDragOverFolder(null);
    if (!draggedPath) return;
    const fileName = draggedPath.split("/").pop() ?? draggedPath;
    const newPath = targetFolder ? `${targetFolder}/${fileName}` : fileName;
    if (
      newPath !== draggedPath &&
      !targetFolder.startsWith(`${draggedPath}/`)
    ) {
      await renameOrMove(draggedPath, newPath);
    }
    setDraggedPath(null);
  };

  const renderRow = (entry: FileEntry, depth: number) => {
    const isExpanded = filterText.trim()
      ? true
      : Boolean(expandedFolders[entry.path]);
    const isActive = activeNotePath === entry.path;
    const isRenaming = renamingPath === entry.path;
    const isDropTarget = dragOverFolder === entry.path && entry.isDir;

    const icon = entry.isDir ? (
      isExpanded ? (
        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#D49A3A]" />
      ) : (
        <Folder className="h-3.5 w-3.5 shrink-0 text-[#D49A3A]/85" />
      )
    ) : entry.extension === "canvas" ? (
      <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-[#3B9B72]" />
    ) : entry.extension === "md" ? (
      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
    ) : (
      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#C93B4B]" />
    );

    return (
      <div
        draggable={!isRenaming}
        onDragStart={(e) => {
          e.stopPropagation();
          setDraggedPath(entry.path);
        }}
        onDragOver={(e) => {
          if (entry.isDir && draggedPath && draggedPath !== entry.path) {
            e.preventDefault();
            setDragOverFolder(entry.path);
          }
        }}
        onDragLeave={() => {
          if (dragOverFolder === entry.path) setDragOverFolder(null);
        }}
        onDrop={(e) => {
          if (entry.isDir) {
            e.preventDefault();
            e.stopPropagation();
            handleDropOnFolder(entry.path);
          }
        }}
        onClick={() => {
          setContextMenu(null);
          if (entry.isDir) {
            toggleFolderExpanded(entry.path);
          } else if (entry.extension === "canvas") {
            openCanvas(entry.path);
          } else if (entry.extension === "md") {
            openNote(entry.path);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({ x: e.clientX, y: e.clientY, entry });
        }}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
          const tx = touch.clientX;
          const ty = touch.clientY;
          longPressTimerRef.current = setTimeout(() => {
            setContextMenu({ x: tx, y: ty, entry });
          }, 500);
        }}
        onTouchEnd={() => {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }}
        onTouchMove={() => {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
        className={`group flex h-[28px] cursor-pointer items-center gap-1.5 rounded-md py-1 pr-2 text-[13px] transition-colors select-none ${
          isDropTarget
            ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
            : isActive
            ? "bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        }`}
      >
        {entry.isDir ? (
          <span className="flex h-4 w-4 items-center justify-center opacity-70">
            {isExpanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </span>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        {icon}
        {isRenaming ? (
          <form
            onSubmit={(e) => handleRenameSubmit(e, entry)}
            className="flex-1"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={(e) => handleRenameSubmit(e as unknown as React.FormEvent, entry)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRenamingPath(null);
              }}
              className="w-full rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] outline-none ring-1 ring-[var(--accent)]"
            />
          </form>
        ) : (
          <span className="flex-1 truncate">
            {entry.extension === "md"
              ? entry.name.replace(/\.md$/i, "")
              : entry.name}
          </span>
        )}
        <button
          type="button"
          title="More options (Rename, Bookmark, Delete)"
          onClick={(e) => {
            e.stopPropagation();
            setContextMenu({ x: e.clientX, y: e.clientY, entry });
          }}
          className="opacity-75 group-hover:opacity-100 rounded p-1 hover:bg-[var(--bg-primary)]"
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const renderEntry = (entry: FileEntry, depth = 0): React.ReactNode => {
    const isExpanded = filterText.trim()
      ? true
      : Boolean(expandedFolders[entry.path]);
    return (
      <div key={entry.path}>
        {renderRow(entry, depth)}
        {entry.isDir && isExpanded && (
          <div>
            {creatingIn?.parent === entry.path && (
              <form
                onSubmit={handleCreateSubmit}
                style={{ paddingLeft: `${(depth + 1) * 14 + 26}px` }}
                className="py-1 pr-2"
              >
                <input
                  autoFocus
                  placeholder={`New ${creatingIn.kind} name...`}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setCreatingIn(null);
                  }}
                  className="w-full rounded bg-[var(--bg-primary)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none ring-1 ring-[var(--accent)]"
                />
              </form>
            )}
            {entry.children.map((child) => renderEntry(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="flex h-full flex-col"
      onClick={() => setContextMenu(null)}
      onDragOver={(e) => {
        if (draggedPath) {
          e.preventDefault();
          setDragOverFolder("");
        }
      }}
      onDrop={(e) => {
        if (draggedPath) {
          e.preventDefault();
          handleDropOnFolder("");
        }
      }}
    >
      {/* Toolbar */}
      <div className="flex items-center justify-between border-b border-[var(--border-color)] px-2.5 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Explorer
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="New Note"
            onClick={() => {
              setCreatingIn({ parent: "", kind: "note" });
              setNewName("");
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <FilePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="New Folder"
            onClick={() => {
              setCreatingIn({ parent: "", kind: "folder" });
              setNewName("");
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="New Canvas"
            onClick={() => {
              setCreatingIn({ parent: "", kind: "canvas" });
              setNewName("");
            }}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
          </button>
          <label
            title="Import Markdown Files"
            className="cursor-pointer rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <input
              type="file"
              accept=".md,.txt"
              multiple
              onChange={handleImportMarkdown}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Filter & Sort */}
      <div className="flex items-center gap-1.5 border-b border-[var(--border-color)] px-2 py-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter files..."
            className="w-full rounded bg-[var(--bg-primary)] py-1 pl-6 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
          />
        </div>
        <select
          aria-label="Sort files"
          value={settings.sortOrder}
          onChange={(e) => updateSettings({ sortOrder: e.target.value })}
          className="rounded bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] text-[var(--text-secondary)] outline-none ring-1 ring-[var(--border-color)]"
        >
          <option value="name-asc">A-Z</option>
          <option value="name-desc">Z-A</option>
          <option value="modified-desc">Newest</option>
          <option value="modified-asc">Oldest</option>
        </select>
      </div>

      {/* Tree */}
      <div
        ref={listContainerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto px-1.5 py-1.5"
      >
        {creatingIn?.parent === "" && (
          <form onSubmit={handleCreateSubmit} className="mb-1 px-2">
            <input
              autoFocus
              placeholder={`New ${creatingIn.kind} name...`}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setCreatingIn(null);
              }}
              className="w-full rounded bg-[var(--bg-primary)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none ring-1 ring-[var(--accent)]"
            />
          </form>
        )}

        {filteredTree.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
            <FileText className="h-7 w-7 text-[var(--text-muted)] opacity-50" />
            <p className="text-xs text-[var(--text-muted)]">
              {filterText
                ? "No files match your filter."
                : "Your vault is empty. Create your first note or import Markdown files."}
            </p>
            {!filterText && (
              <button
                type="button"
                onClick={() => {
                  setCreatingIn({ parent: "", kind: "note" });
                  setNewName("");
                }}
                className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                Create First Note
              </button>
            )}
          </div>
        ) : useVirtualTree ? (
          (() => {
            const totalHeight = flatRows.length * ROW_HEIGHT;
            const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 10);
            const endIdx = Math.min(
              flatRows.length,
              Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + 10
            );
            const slice = flatRows.slice(startIdx, endIdx);
            return (
              <div style={{ height: `${totalHeight}px`, position: "relative" }}>
                <div
                  style={{
                    transform: `translateY(${startIdx * ROW_HEIGHT}px)`,
                  }}
                >
                  {slice.map(({ entry, depth }) => (
                    <div key={entry.path}>{renderRow(entry, depth)}</div>
                  ))}
                </div>
              </div>
            );
          })()
        ) : (
          filteredTree.map((entry) => renderEntry(entry, 0))
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          style={{
            top: Math.min(contextMenu.y, Math.max(8, window.innerHeight - 280)),
            left: Math.min(contextMenu.x, Math.max(8, window.innerWidth - 205)),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] py-1 shadow-xl"
        >
          {contextMenu.entry.isDir && (
            <>
              <button
                type="button"
                onClick={() => {
                  setFolderExpanded(contextMenu.entry.path, true);
                  setCreatingIn({
                    parent: contextMenu.entry.path,
                    kind: "note",
                  });
                  setNewName("");
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                <FilePlus className="h-3.5 w-3.5" /> New Note Here
              </button>
              <button
                type="button"
                onClick={() => {
                  setFolderExpanded(contextMenu.entry.path, true);
                  setCreatingIn({
                    parent: contextMenu.entry.path,
                    kind: "folder",
                  });
                  setNewName("");
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                <FolderPlus className="h-3.5 w-3.5" /> New Folder Here
              </button>
              <button
                type="button"
                onClick={() => {
                  setFolderExpanded(contextMenu.entry.path, true);
                  setCreatingIn({
                    parent: contextMenu.entry.path,
                    kind: "canvas",
                  });
                  setNewName("");
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                <LayoutDashboard className="h-3.5 w-3.5" /> New Canvas Here
              </button>
              <button
                type="button"
                onClick={() => {
                  openDatabaseTab(contextMenu.entry.path);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--accent)] hover:bg-[var(--bg-tertiary)]"
              >
                <Table2 className="h-3.5 w-3.5" /> Open as Database / Board
              </button>
              <div className="my-1 border-t border-[var(--border-color)]" />
            </>
          )}

          {!contextMenu.entry.isDir && contextMenu.entry.extension === "md" && (
            <>
              <button
                type="button"
                onClick={() => {
                  openNote(contextMenu.entry.path, { pane: "secondary" });
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                <FileText className="h-3.5 w-3.5" /> Open in Split Pane
              </button>
              <button
                type="button"
                onClick={() => {
                  duplicateNote(contextMenu.entry.path);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const e = contextMenu.entry;
              addBookmark(
                e.isDir ? "folder" : e.extension === "canvas" ? "canvas" : "note",
                e.path,
                e.name.replace(/\.md$/i, "")
              );
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
          >
            <Star className="h-3.5 w-3.5" /> Bookmark
          </button>

          <button
            type="button"
            onClick={() => {
              setRenamingPath(contextMenu.entry.path);
              setRenameValue(contextMenu.entry.name);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-tertiary)]"
          >
            <Pencil className="h-3.5 w-3.5" /> Rename
          </button>

          <button
            type="button"
            onClick={() => {
              deleteItem(contextMenu.entry.path);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}
    </div>
  );
};
