import React, { useEffect, useMemo, useState } from "react";
import { FileText, LayoutDashboard, Plus, Search } from "lucide-react";
import { useNexusStore } from "../store/useNexusStore";
import type { FileEntry } from "../types/nexus";

function collectAllFiles(entries: FileEntry[]): FileEntry[] {
  const out: FileEntry[] = [];
  for (const e of entries) {
    if (e.isDir) out.push(...collectAllFiles(e.children));
    else if (e.extension === "md" || e.extension === "canvas") out.push(e);
  }
  return out;
}

export const QuickSwitcher: React.FC = () => {
  const {
    quickSwitcherOpen,
    setQuickSwitcherOpen,
    fileTree,
    openNote,
    openCanvas,
    createNote,
  } = useNexusStore();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const allFiles = useMemo(() => collectAllFiles(fileTree), [fileTree]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allFiles.slice(0, 30);
    return allFiles
      .filter(
        (f) =>
          f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [allFiles, query]);

  useEffect(() => {
    if (quickSwitcherOpen) {
      setQuery("");
      setSelectedIdx(0);
    }
  }, [quickSwitcherOpen]);

  if (!quickSwitcherOpen) return null;

  const openSelected = () => {
    const item = filtered[selectedIdx];
    setQuickSwitcherOpen(false);
    if (item) {
      if (item.extension === "canvas") openCanvas(item.path);
      else openNote(item.path);
    } else if (query.trim()) {
      createNote(`${query.trim()}.md`);
    }
  };

  return (
    <div
      onClick={() => setQuickSwitcherOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-20 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-color)] px-3 py-2.5">
          <Search className="h-4 w-4 text-[var(--accent)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuickSwitcherOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                openSelected();
              }
            }}
            placeholder="Find or create a note..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.map((f, idx) => (
            <button
              key={f.path}
              type="button"
              onClick={() => {
                setQuickSwitcherOpen(false);
                if (f.extension === "canvas") openCanvas(f.path);
                else openNote(f.path);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                idx === selectedIdx
                  ? "bg-[var(--accent)]/20 text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                {f.extension === "canvas" ? (
                  <LayoutDashboard className="h-3.5 w-3.5 text-[#3B9B72]" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                )}
                <span className="font-medium">
                  {f.name.replace(/\.(md|canvas)$/i, "")}
                </span>
              </span>
              <span className="ml-2 truncate text-[10px] text-[var(--text-muted)]">
                {f.path}
              </span>
            </button>
          ))}

          {query.trim() && filtered.length === 0 && (
            <button
              type="button"
              onClick={() => {
                setQuickSwitcherOpen(false);
                createNote(`${query.trim()}.md`);
              }}
              className="flex w-full items-center gap-2 rounded-lg bg-[var(--accent)]/15 px-3 py-2.5 text-xs text-[var(--accent)] hover:bg-[var(--accent)]/25"
            >
              <Plus className="h-4 w-4" />
              <span>Create "{query.trim()}.md"</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
