import React, { useEffect, useRef, useState } from "react";
import { FileText, Folder, Hash, Search as SearchIcon, Sparkles, Quote } from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { SearchHit } from "../types/nexus";

interface SearchPanelProps {
  compact?: boolean;
}

export const SearchPanel: React.FC<SearchPanelProps> = ({ compact = false }) => {
  const { openNote, tags } = useNexusStore();
  const [query, setQuery] = useState("");
  const [fuzzy, setFuzzy] = useState(true);
  const [exactPhrase, setExactPhrase] = useState(false);
  const [tagFilter, setTagFilter] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const hasCriteria =
      query.trim().length > 0 || tagFilter.trim().length > 0;
    if (!hasCriteria) {
      setHits([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await nexusApi.searchNotes({
          query,
          fuzzy: exactPhrase ? false : fuzzy,
          exactPhrase,
          tagFilter: tagFilter.trim() || null,
          folderFilter: folderFilter.trim() || null,
          limit: 50,
        });
        setHits(res);
        setSelectedIdx(0);
      } catch (e) {
        console.error("Search failed", e);
      } finally {
        setLoading(false);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [query, fuzzy, exactPhrase, tagFilter, folderFilter]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (hits.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(i + 1, hits.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = hits[selectedIdx];
      if (target) openNote(target.path);
    }
  };

  return (
    <div
      className={`flex h-full flex-col ${
        compact ? "" : "mx-auto w-full max-w-4xl px-6 py-6"
      }`}
    >
      <div className="border-b border-[var(--border-color)] p-2.5">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Full-text search across notes..."
            className="w-full rounded-md bg-[var(--bg-primary)] py-1.5 pl-8 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
          />
        </div>

        {/* Toggles */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setExactPhrase((v) => !v);
              if (!exactPhrase) setFuzzy(false);
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ring-1 transition ${
              exactPhrase
                ? "bg-[var(--accent)]/20 text-[var(--accent)] ring-[var(--accent)]"
                : "text-[var(--text-secondary)] ring-[var(--border-color)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Quote className="h-3 w-3" /> Exact Phrase
          </button>

          <button
            type="button"
            onClick={() => {
              setFuzzy((v) => !v);
              if (!fuzzy) setExactPhrase(false);
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] ring-1 transition ${
              fuzzy && !exactPhrase
                ? "bg-[var(--accent)]/20 text-[var(--accent)] ring-[var(--accent)]"
                : "text-[var(--text-secondary)] ring-[var(--border-color)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Sparkles className="h-3 w-3" /> Fuzzy
          </button>
        </div>

        {/* Tag & Folder Filters */}
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <div className="relative">
            <Hash className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              list="nexus-search-tags"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="Filter tag..."
              className="w-full rounded bg-[var(--bg-primary)] py-1 pl-6 pr-1.5 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
            />
            <datalist id="nexus-search-tags">
              {tags.map((t) => (
                <option key={t.tag} value={t.tag} />
              ))}
            </datalist>
          </div>
          <div className="relative">
            <Folder className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              placeholder="Folder..."
              className="w-full rounded bg-[var(--bg-primary)] py-1 pl-6 pr-1.5 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      </div>

      {/* Results */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {loading && (
          <div className="py-4 text-center text-xs text-[var(--text-muted)]">
            Searching Tantivy index...
          </div>
        )}

        {!loading && hits.length === 0 && (query.trim() || tagFilter.trim()) && (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            No matching notes found.
          </div>
        )}

        {!loading && !query.trim() && !tagFilter.trim() && (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            Type keywords or select a tag filter to search across your entire vault.
            Use Up/Down arrows and Enter to open.
          </div>
        )}

        {hits.map((hit, idx) => (
          <button
            key={hit.path}
            type="button"
            onClick={() => openNote(hit.path)}
            className={`w-full rounded-lg border p-2.5 text-left transition ${
              idx === selectedIdx
                ? "border-[var(--accent)] bg-[var(--accent)]/10"
                : "border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                {hit.title}
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">
                {hit.folder || "Root"}
              </span>
            </div>
            <div
              className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)] [&_b]:rounded [&_b]:bg-amber-400/25 [&_b]:px-0.5 [&_b]:font-semibold [&_b]:text-amber-300"
              dangerouslySetInnerHTML={{ __html: hit.snippet }}
            />
            {hit.tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {hit.tags.slice(0, 5).map((t) => (
                  <span
                    key={t}
                    className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};
