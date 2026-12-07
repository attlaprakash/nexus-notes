import React, { Suspense, lazy, useMemo, useState } from "react";
import {
  ArrowUpRight,
  GitFork,
  Link2,
  ListTree,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";

const GraphView = lazy(() =>
  import("./GraphView").then((m) => ({ default: m.GraphView }))
);

export const RightSidebar: React.FC = () => {
  const {
    settings,
    activePane,
    rightSidebarView,
    setRightSidebarView,
    notesByPath,
    openNote,
    createNote,
    updateFrontmatter,
    updateSettings,
    refreshVault,
    setToast,
    zenMode,
  } = useNexusStore();

  const [propKey, setPropKey] = useState("");
  const [propVal, setPropVal] = useState("");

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

  if (zenMode || !settings.rightSidebarOpen) return null;

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = settings.rightSidebarWidth;
    const onMove = (mv: MouseEvent) => {
      const nextW = Math.max(220, Math.min(520, startW - (mv.clientX - startX)));
      updateSettings({ rightSidebarWidth: nextW });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleLinkUnlinkedMention = async (
    sourcePath: string,
    targetTitle: string
  ) => {
    try {
      const srcDoc = await nexusApi.readNote(sourcePath);
      const escaped = targetTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<!\\[\\[)\\b${escaped}\\b(?!\\]\\])`, "i");
      const updatedContent = srcDoc.content.replace(re, `[[${targetTitle}]]`);
      if (updatedContent !== srcDoc.content) {
        await nexusApi.saveNote(sourcePath, updatedContent);
        if (activeNotePath) {
          await openNote(activeNotePath);
        }
        await refreshVault();
        setToast(`Linked mention in ${sourcePath}`);
      }
    } catch (e) {
      setToast(`Failed to link mention: ${String(e)}`);
    }
  };

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !propKey.trim()) return;
    const key = propKey.trim();
    const raw = propVal.trim();
    let parsedVal: unknown = raw;
    if (raw === "true") parsedVal = true;
    else if (raw === "false") parsedVal = false;
    else if (raw.includes(",")) {
      parsedVal = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    const nextFm = { ...(activeNote.frontmatter ?? {}), [key]: parsedVal };
    await updateFrontmatter(activeNote.path, nextFm);
    setPropKey("");
    setPropVal("");
  };

  const handleDeleteProperty = async (key: string) => {
    if (!activeNote) return;
    const nextFm = { ...(activeNote.frontmatter ?? {}) };
    delete nextFm[key];
    await updateFrontmatter(activeNote.path, nextFm);
  };

  return (
    <div
      style={{ width: `${settings.rightSidebarWidth}px` }}
      className="relative flex h-full shrink-0 flex-col border-l border-[var(--border-color)] bg-[var(--bg-secondary)] max-md:fixed max-md:top-11 max-md:bottom-6 max-md:right-0 max-md:z-30 max-md:max-w-[88vw] max-md:shadow-2xl"
    >
      {/* Left-edge Resize Handle */}
      <div
        onMouseDown={handleResizeMouseDown}
        className="absolute left-0 top-0 h-full w-1 cursor-col-resize transition hover:bg-[var(--accent)]"
      />

      {/* Tabs */}
      <div className="flex items-center border-b border-[var(--border-color)] bg-[var(--bg-primary)] px-1.5 py-1">
        {(
          [
            { id: "backlinks", label: "Links", icon: Link2 },
            { id: "outline", label: "Outline", icon: ListTree },
            { id: "properties", label: "Props", icon: SlidersHorizontal },
            { id: "local-graph", label: "Graph", icon: GitFork },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setRightSidebarView(id)}
            className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
              rightSidebarView === id
                ? "bg-[var(--bg-tertiary)] text-[var(--accent)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {!activeNote ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            Open a note to inspect its backlinks, outline, properties, and local graph.
          </div>
        ) : (
          <>
            {rightSidebarView === "backlinks" && (
              <div className="space-y-4">
                {/* Backlinks */}
                <section>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Linked Mentions ({activeNote.backlinks.length})
                  </h4>
                  {activeNote.backlinks.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No notes link to this note yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeNote.backlinks.map((bl, idx) => (
                        <button
                          key={`${bl.sourcePath}-${bl.lineNumber}-${idx}`}
                          type="button"
                          onClick={() =>
                            openNote(bl.sourcePath, { line: bl.lineNumber })
                          }
                          className="w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-2 text-left transition hover:border-[var(--accent)]"
                        >
                          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                            <span className="truncate">
                              {bl.sourcePath.replace(/\.md$/i, "")}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              L{bl.lineNumber}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                            {bl.contextSnippet}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Outgoing Links */}
                <section>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Outgoing Links ({activeNote.outgoingLinks.length})
                  </h4>
                  {activeNote.outgoingLinks.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No outgoing links in this note.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {activeNote.outgoingLinks.map((ol, idx) => (
                        <button
                          key={`${ol.targetRaw}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (ol.resolvedPath) {
                              openNote(ol.resolvedPath);
                            } else if (!ol.isEmbed && ol.targetNote) {
                              createNote(`${ol.targetNote}.md`);
                            }
                          }}
                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
                        >
                          <span
                            className={`truncate ${
                              ol.resolvedPath
                                ? "text-[var(--text-primary)]"
                                : "text-amber-400/90"
                            }`}
                          >
                            {ol.targetNote || ol.targetRaw}
                          </span>
                          <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                            {ol.resolvedPath ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              "Create"
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Unlinked Mentions */}
                <section>
                  <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Unlinked Mentions ({activeNote.unlinkedMentions.length})
                  </h4>
                  {activeNote.unlinkedMentions.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No unlinked mentions found.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeNote.unlinkedMentions.map((um, idx) => (
                        <div
                          key={`${um.sourcePath}-${idx}`}
                          className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                openNote(um.sourcePath, { line: um.lineNumber })
                              }
                              className="truncate text-xs font-medium text-[var(--text-primary)] hover:underline"
                            >
                              {um.sourceTitle}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleLinkUnlinkedMention(
                                  um.sourcePath,
                                  activeNote.title
                                )
                              }
                              className="rounded bg-[var(--accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/30"
                            >
                              Link
                            </button>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                            {um.contextSnippet}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {rightSidebarView === "outline" && (
              <div>
                <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Document Outline
                </h4>
                {activeNote.headings.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Add headings (# H1, ## H2...) to see the outline.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {activeNote.headings.map((h, idx) => (
                      <button
                        key={`${h.slug}-${idx}`}
                        type="button"
                        onClick={() =>
                          useNexusStore.setState({
                            jumpRequest: {
                              path: activeNote.path,
                              line: h.line,
                              ts: Date.now(),
                            },
                          })
                        }
                        style={{ paddingLeft: `${(h.level - 1) * 12 + 6}px` }}
                        className="flex w-full items-center justify-between rounded py-1 pr-2 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
                      >
                        <span className="truncate">{h.text}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          H{h.level}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {rightSidebarView === "properties" && (
              <div className="space-y-3">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Note Properties (YAML)
                </h4>
                <div className="space-y-2">
                  {Object.entries(activeNote.frontmatter ?? {}).map(
                    ([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                            {k}
                          </div>
                          <div className="truncate text-[var(--text-primary)]">
                            {Array.isArray(v) ? v.join(", ") : String(v)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteProperty(k)}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )
                  )}
                </div>

                <form
                  onSubmit={handleAddProperty}
                  className="space-y-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-2.5"
                >
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Add / Update Property
                  </div>
                  <input
                    value={propKey}
                    onChange={(e) => setPropKey(e.target.value)}
                    placeholder="Property key (e.g. status, tags)"
                    className="w-full rounded bg-[var(--bg-secondary)] px-2 py-1 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
                  />
                  <input
                    value={propVal}
                    onChange={(e) => setPropVal(e.target.value)}
                    placeholder="Value (comma-separated for list)"
                    className="w-full rounded bg-[var(--bg-secondary)] px-2 py-1 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1 rounded bg-[var(--accent)] py-1 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" /> Save Property
                  </button>
                </form>
              </div>
            )}

            {rightSidebarView === "local-graph" && (
              <div className="h-80 w-full overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]">
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                      Loading graph...
                    </div>
                  }
                >
                  <GraphView localRoot={activeNote.path} compact />
                </Suspense>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
