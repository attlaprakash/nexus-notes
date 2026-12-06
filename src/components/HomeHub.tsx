import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Circle,
  FilePlus,
  GitFork,
  HelpCircle,
  LayoutTemplate,
  RotateCcw,
  Sparkles,
  Table2,
  X,
} from "lucide-react";
import {
  STARTER_TEMPLATES,
  renderStarterTemplate,
  type StarterTemplate,
} from "../data/templates";
import { useNexusStore } from "../store/useNexusStore";
import type { FileEntry } from "../types/nexus";

function collectRecentMd(entries: FileEntry[]): FileEntry[] {
  const out: FileEntry[] = [];
  for (const e of entries) {
    if (e.isDir) out.push(...collectRecentMd(e.children));
    else if (e.extension === "md") out.push(e);
  }
  return out
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6);
}

export const HomeHub: React.FC = () => {
  const {
    stats,
    fileTree,
    settings,
    createNote,
    openNote,
    openDailyNote,
    openSpecialTab,
    openDatabaseTab,
    updateSettings,
    completeOnboardingStep,
    setToast,
  } = useNexusStore();

  const [customTitle, setCustomTitle] = useState("");
  const [selectedTpl, setSelectedTpl] = useState<StarterTemplate | null>(null);

  const recentNotes = useMemo(() => collectRecentMd(fileTree), [fileTree]);
  const completedSteps = settings.onboardingCompletedSteps ?? [];

  const steps = [
    {
      id: "first-note",
      title: "Create your first note",
      desc: "Start writing in Charcoal + Forest Green Markdown mode.",
      actionLabel: "New Note",
      run: async () => {
        const stamp = new Date().toISOString().slice(0, 10);
        await createNote(`My First Note (${stamp}).md`);
        completeOnboardingStep("first-note");
      },
    },
    {
      id: "slash-commands",
      title: "Try Notion-style '/' Slash Commands",
      desc: "Type '/' inside any note to insert headings, colored text, callouts, or toggles.",
      actionLabel: "Open Editor",
      run: async () => {
        if (recentNotes[0]) await openNote(recentNotes[0].path);
        else await createNote("Slash Commands Scratchpad.md");
        completeOnboardingStep("slash-commands");
      },
    },
    {
      id: "wikilink",
      title: "Connect notes using [[Wikilinks]]",
      desc: "Type [[Note Name]] to link thoughts and view automatic Backlinks.",
      actionLabel: "Learn Linking",
      run: () => {
        openSpecialTab("help", "Help & Guides");
        completeOnboardingStep("wikilink");
      },
    },
    {
      id: "graph",
      title: "Explore the Knowledge Graph",
      desc: "Visualize connected notes, clusters, and orphan notes interactively.",
      actionLabel: "Open Graph",
      run: () => {
        openSpecialTab("graph", "Knowledge Graph");
        completeOnboardingStep("graph");
      },
    },
    {
      id: "calendar",
      title: "Plan on the Calendar",
      desc: "Schedule birthdays, bill payments, daily tasks, and meetings.",
      actionLabel: "Open Calendar",
      run: () => {
        openSpecialTab("calendar", "Calendar");
        completeOnboardingStep("calendar");
      },
    },
  ];

  const doneCount = steps.filter((s) => completedSteps.includes(s.id)).length;
  const pct = Math.round((doneCount / steps.length) * 100);

  const toggleStepDone = (id: string) => {
    const exists = completedSteps.includes(id);
    const next = exists
      ? completedSteps.filter((x) => x !== id)
      : [...completedSteps, id];
    updateSettings({ onboardingCompletedSteps: next });
  };

  const handleCreateFromTemplate = async (tpl: StarterTemplate) => {
    const title = customTitle.trim() || `${tpl.name} ${new Date().toISOString().slice(0, 10)}`;
    const safeTitle = title.replace(/[<>:"/\\|?*]/g, "-");
    const today = new Date().toISOString().slice(0, 10);
    let path = tpl.suggestedFileName
      .replace(/\{\{date\}\}/g, today)
      .replace(/\{\{title\}\}/g, safeTitle);
    if (!path.endsWith(".md")) path += ".md";
    const body = renderStarterTemplate(tpl, title);
    await createNote(path, body);
    completeOnboardingStep("first-note");
    setSelectedTpl(null);
    setCustomTitle("");
    setToast(`Created from template: ${tpl.name}`);
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-primary)] px-6 py-8">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Hero Banner */}
        <section className="relative overflow-hidden rounded-2xl border border-[var(--border-color)] bg-gradient-to-br from-[#181B1B] via-[#151E1A] to-[#231518] p-6 shadow-lg">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#2E7D5B]/40 bg-[#2E7D5B]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#4CC38A]">
                <Sparkles className="h-3 w-3" /> Local-First Workspace ·{" "}
                {stats?.vaultName ?? "Nexus Vault"}
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#EDF2EF]">
                Welcome to Nexus Notes
              </h1>
              <p className="mt-1.5 text-sm text-[#A5B0AA]">
                Write connected Markdown notes, organize folders as Notion-style
                tables and finance/task boards, and schedule birthdays, payments,
                and daily plans on your local calendar.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openSpecialTab("help", "Help & Guides")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs font-medium text-[#EDF2EF] transition hover:border-[var(--accent)]"
              >
                <HelpCircle className="h-4 w-4 text-[#4CC38A]" /> Help Articles
              </button>
              <button
                type="button"
                onClick={() => {
                  const stamp = new Date().toISOString().slice(0, 10);
                  createNote(`Untitled-${stamp}.md`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E7D5B] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#3B9B72]"
              >
                <FilePlus className="h-4 w-4" /> New Note
              </button>
            </div>
          </div>

          {/* Vault Metrics Strip */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Markdown Notes", value: stats?.noteCount ?? 0, accent: "text-[#4CC38A]" },
              { label: "Connected Links", value: stats?.linkCount ?? 0, accent: "text-[#EDF2EF]" },
              { label: "Active Tags", value: stats?.tagCount ?? 0, accent: "text-[#D49A3A]" },
              { label: "Unresolved Links", value: stats?.unresolvedLinkCount ?? 0, accent: "text-[#E04F5F]" },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5"
              >
                <div className={`text-lg font-bold ${m.accent}`}>{m.value}</div>
                <div className="text-[11px] text-[#A5B0AA]">{m.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Quick Navigation Cards */}
        <section>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Quick Workspace Actions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => openDailyNote()}
              className="group flex flex-col items-start gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-left transition hover:border-[var(--accent)] hover:bg-[var(--bg-tertiary)]"
            >
              <div className="rounded-lg bg-[var(--accent-soft)] p-2 text-[var(--accent)]">
                <CalendarDays className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold">Today&apos;s Daily Note</div>
              <div className="text-xs text-[var(--text-muted)]">
                Open or create today&apos;s daily log and checklist.
              </div>
            </button>

            <button
              type="button"
              onClick={() => openSpecialTab("calendar", "Calendar")}
              className="group flex flex-col items-start gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-left transition hover:border-[#C93B4B] hover:bg-[var(--bg-tertiary)]"
            >
              <div className="rounded-lg bg-[var(--crimson-soft)] p-2 text-[#E04F5F]">
                <Calendar className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold">Calendar & Due Dates</div>
              <div className="text-xs text-[var(--text-muted)]">
                Track birthdays, payments, deadlines & events.
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDatabaseTab("")}
              className="group flex flex-col items-start gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-left transition hover:border-[var(--accent)] hover:bg-[var(--bg-tertiary)]"
            >
              <div className="rounded-lg bg-[var(--accent-soft)] p-2 text-[var(--accent)]">
                <Table2 className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold">Vault Database & Finance</div>
              <div className="text-xs text-[var(--text-muted)]">
                View notes as Table, Kanban Board, or Gallery with totals.
              </div>
            </button>

            <button
              type="button"
              onClick={() => openSpecialTab("graph", "Knowledge Graph")}
              className="group flex flex-col items-start gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4 text-left transition hover:border-[var(--accent)] hover:bg-[var(--bg-tertiary)]"
            >
              <div className="rounded-lg bg-[var(--accent-soft)] p-2 text-[var(--accent)]">
                <GitFork className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold">Knowledge Graph</div>
              <div className="text-xs text-[var(--text-muted)]">
                Explore links and clusters across your vault.
              </div>
            </button>
          </div>
        </section>

        {/* Starting Steps Onboarding Checklist */}
        {!settings.onboardingDismissed && (
          <section className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Getting Started Checklist ({doneCount}/{steps.length} complete)
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Follow these quick steps to learn the essentials.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  title="Reset progress"
                  onClick={() => updateSettings({ onboardingCompletedSteps: [] })}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)]"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
                <button
                  type="button"
                  title="Hide checklist"
                  onClick={() => updateSettings({ onboardingDismissed: true })}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
              <div
                style={{ width: `${pct}%` }}
                className="h-full rounded-full bg-gradient-to-r from-[#2E7D5B] to-[#3B9B72] transition-all duration-300"
              />
            </div>

            <div className="mt-4 divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)]">
              {steps.map((step) => {
                const done = completedSteps.includes(step.id);
                return (
                  <div
                    key={step.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleStepDone(step.id)}
                        className="mt-0.5 text-[var(--accent)]"
                      >
                        {done ? (
                          <CheckCircle2 className="h-4 w-4 text-[#3B9B72]" />
                        ) : (
                          <Circle className="h-4 w-4 text-[var(--text-muted)]" />
                        )}
                      </button>
                      <div>
                        <div
                          className={`text-xs font-semibold ${
                            done
                              ? "line-through text-[var(--text-muted)]"
                              : "text-[var(--text-primary)]"
                          }`}
                        >
                          {step.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {step.desc}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={step.run}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {step.actionLabel} <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Starter Templates & Recent Notes */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LayoutTemplate className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold">
                  Customizable Starter Templates
                </h2>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                Click any template to customize & create
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setSelectedTpl(tpl);
                    setCustomTitle(tpl.name);
                  }}
                  className="flex items-start gap-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 text-left transition hover:border-[var(--accent)]"
                >
                  <span className="text-lg leading-none">{tpl.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {tpl.name}
                      </span>
                      <span className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {tpl.category}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                      {tpl.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {selectedTpl && (
              <div className="mt-3 rounded-xl border border-[var(--accent)] bg-[var(--bg-primary)] p-3">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Create from "{selectedTpl.icon} {selectedTpl.name}"
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Enter note title..."
                    className="flex-1 rounded-md bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateFromTemplate(selectedTpl)}
                    className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    Create Note
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTpl(null)}
                    className="rounded-md px-2 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#C93B4B]" />
                <h2 className="text-sm font-semibold">Recent Notes</h2>
              </div>
              {settings.onboardingDismissed && (
                <button
                  type="button"
                  onClick={() => updateSettings({ onboardingDismissed: false })}
                  className="text-[11px] text-[var(--accent)] hover:underline"
                >
                  Show Guide
                </button>
              )}
            </div>

            {recentNotes.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                No notes yet. Create a blank note or pick a starter template!
              </div>
            ) : (
              <div className="space-y-1.5">
                {recentNotes.map((n) => (
                  <button
                    key={n.path}
                    type="button"
                    onClick={() => openNote(n.path)}
                    className="flex w-full items-center justify-between rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs transition hover:border-[var(--accent)]"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {n.name.replace(/\.md$/i, "")}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] text-[var(--text-muted)]">
                      {n.updatedAt.slice(0, 10)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
