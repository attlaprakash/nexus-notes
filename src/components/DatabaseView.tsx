import React, { useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  DollarSign,
  ExternalLink,
  FilePlus,
  Image as ImageIcon,
  Kanban,
  LayoutGrid,
  LayoutTemplate,
  Palette,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Table2,
  Wallet,
} from "lucide-react";
import {
  STARTER_TEMPLATES,
  renderStarterTemplate,
  type StarterTemplate,
} from "../data/templates";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { DatabaseRecord, FileEntry, FolderDatabaseSummary } from "../types/nexus";

const STATUS_COLUMNS = ["Backlog", "To Do", "In Progress", "Done"];
const CATEGORIES = ["Expense", "Income", "Task", "Personal", "General"];
const DATE_TYPES = ["note", "daily", "payment", "birthday", "deadline", "meeting", "reminder"];
const ROW_TEXT_COLORS = [
  { label: "Default", value: "" },
  { label: "Forest", value: "#3B9B72" },
  { label: "Crimson", value: "#E04F5F" },
  { label: "Amber", value: "#D49A3A" },
  { label: "Sky", value: "#38BDF8" },
];

function collectFolders(entries: FileEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (e.isDir) {
      out.push(e.path);
      out.push(...collectFolders(e.children));
    }
  }
  return out;
}

export const DatabaseView: React.FC<{ initialFolder?: string }> = ({
  initialFolder = "",
}) => {
  const {
    fileTree,
    settings,
    openNote,
    createNote,
    renameOrMove,
    updateFrontmatter,
    toggleTaskCheckbox,
    setToast,
    refreshVault,
  } = useNexusStore();

  const [folderFilter, setFolderFilter] = useState(initialFolder);
  const [viewMode, setViewMode] = useState<"table" | "board" | "gallery">("table");
  const [summary, setSummary] = useState<FolderDatabaseSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedTasksPath, setExpandedTasksPath] = useState<string | null>(null);
  const [draggedCardPath, setDraggedCardPath] = useState<string | null>(null);
  const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({});

  // Customizable Template Modal state
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [chosenTpl, setChosenTpl] = useState<StarterTemplate>(STARTER_TEMPLATES[1]);
  const [tplTitle, setTplTitle] = useState("New Entry");
  const [tplBody, setTplBody] = useState(renderStarterTemplate(STARTER_TEMPLATES[1], "New Entry"));
  const [saveAsVaultTemplate, setSaveAsVaultTemplate] = useState(false);
  const [renamingRecPath, setRenamingRecPath] = useState<string | null>(null);
  const [renameRecInput, setRenameRecInput] = useState("");

  const folders = useMemo(() => collectFolders(fileTree), [fileTree]);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await nexusApi.listDatabaseRecords(folderFilter || null);
      setSummary(res);

      // Load thumbnail previews for image attachments
      for (const rec of res.records) {
        const atts = Array.isArray(rec.frontmatter?.attachments)
          ? (rec.frontmatter.attachments as string[])
          : [];
        for (const att of atts) {
          if (/\.(png|jpe?g|gif|webp|svg)$/i.test(att) && !attachmentPreviews[att]) {
            nexusApi
              .readAttachmentDataUrl(att)
              .then((url) =>
                setAttachmentPreviews((prev) => ({ ...prev, [att]: url }))
              )
              .catch(() => {});
          }
        }
      }
    } catch (e) {
      console.error("Database load error", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [folderFilter, fileTree]);

  const filteredRecords = useMemo(() => {
    const recs = summary?.records ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recs;
    return recs.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [summary, searchQuery]);

  const updateField = async (
    rec: DatabaseRecord,
    key: string,
    value: unknown
  ) => {
    const nextFm = { ...(rec.frontmatter ?? {}), [key]: value };
    if (value === "" || value === null || value === undefined) {
      delete nextFm[key];
    }
    await updateFrontmatter(rec.path, nextFm);
    await loadData();
  };

  const handleAttachFileToRecord = async (
    rec: DatabaseRecord,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const savedRel = await nexusApi.saveAttachmentBase64(
          settings.attachmentsFolder,
          file.name,
          String(reader.result)
        );
        const existing = Array.isArray(rec.frontmatter?.attachments)
          ? (rec.frontmatter.attachments as string[])
          : [];
        await updateField(rec, "attachments", [...existing, savedRel]);
        setToast(`Attached ${file.name} to ${rec.title}`);
      } catch (err) {
        setToast(`Attachment failed: ${String(err)}`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleQuickCreateInStatus = async (status: string) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const prefix = folderFilter ? `${folderFilter}/` : "";
    const today = new Date().toISOString().slice(0, 10);
    await createNote(
      `${prefix}Item-${stamp}.md`,
      `---\ntitle: New ${status} Item\nstatus: "${status}"\ndate: "${today}"\ncategory: "Task"\nbudget: 0\namount: 0\n---\n\n# New ${status} Item\n\n- [ ] First task\n`
    );
    await loadData();
  };

  const handleToggleTaskInDb = async (recPath: string, taskIndex: number) => {
    await toggleTaskCheckbox(recPath, taskIndex);
    await loadData();
  };

  const handleCreateFromCustomTemplate = async () => {
    const title = tplTitle.trim() || `Entry-${Date.now()}`;
    const safeName = title.replace(/[<>:"/\\|?*]/g, "-");
    const targetPath = folderFilter
      ? `${folderFilter}/${safeName}.md`
      : `${safeName}.md`;
    await createNote(targetPath, tplBody);
    if (saveAsVaultTemplate) {
      await nexusApi.createNote(
        `${settings.templatesFolder}/${safeName} Template.md`,
        tplBody
      );
      await refreshVault();
    }
    setTemplateModalOpen(false);
    await loadData();
    setToast(`Created "${title}" from template`);
  };

  const taskPct =
    summary && summary.totalTasks > 0
      ? Math.round((summary.completedTasks / summary.totalTasks) * 100)
      : 0;
  const budgetRemaining = (summary?.totalBudget ?? 0) - (summary?.totalExpense ?? 0);

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Table2 className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Folder Database
          </span>
          <select
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            className="rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs outline-none ring-1 ring-[var(--border-color)]"
          >
            <option value="">All Vault Notes</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter rows..."
            className="w-40 rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                viewMode === "table"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Table2 className="h-3 w-3" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                viewMode === "board"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Kanban className="h-3 w-3" /> Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode("gallery")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                viewMode === "gallery"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <LayoutGrid className="h-3 w-3" /> Gallery
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setChosenTpl(STARTER_TEMPLATES[1]);
              setTplTitle(`Item ${new Date().toISOString().slice(0, 10)}`);
              setTplBody(
                renderStarterTemplate(
                  STARTER_TEMPLATES[1],
                  `Item ${new Date().toISOString().slice(0, 10)}`
                )
              );
              setTemplateModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1 text-xs hover:border-[var(--accent)]"
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-[var(--accent)]" /> New from Template
          </button>

          <button
            type="button"
            onClick={() => handleQuickCreateInStatus("To Do")}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> New Entry
          </button>

          <button
            type="button"
            title="Refresh"
            onClick={loadData}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Finance & Daily Task Live Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/50 px-4 py-2.5 text-xs">
        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] uppercase text-[var(--text-muted)]">
            <Wallet className="h-3 w-3 text-[#D49A3A]" /> Total Budget
          </div>
          <div className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
            ${(summary?.totalBudget ?? 0).toFixed(2)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] uppercase text-[var(--text-muted)]">
            <DollarSign className="h-3 w-3 text-[#E04F5F]" /> Total Spent
          </div>
          <div className="mt-0.5 text-sm font-bold text-[#E04F5F]">
            ${(summary?.totalExpense ?? 0).toFixed(2)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] uppercase text-[var(--text-muted)]">
            <DollarSign className="h-3 w-3 text-[#3B9B72]" /> Total Income
          </div>
          <div className="mt-0.5 text-sm font-bold text-[#3B9B72]">
            ${(summary?.totalIncome ?? 0).toFixed(2)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
          <div className="text-[10px] uppercase text-[var(--text-muted)]">
            Budget Remaining
          </div>
          <div
            className={`mt-0.5 text-sm font-bold ${
              budgetRemaining >= 0 ? "text-[#3B9B72]" : "text-[#E04F5F]"
            }`}
          >
            ${budgetRemaining.toFixed(2)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2">
          <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-muted)]">
            <span className="flex items-center gap-1">
              <CheckSquare className="h-3 w-3 text-[var(--accent)]" /> Daily Tasks
            </span>
            <span>{taskPct}%</span>
          </div>
          <div className="mt-0.5 text-xs font-bold text-[var(--text-primary)]">
            {summary?.completedTasks ?? 0} / {summary?.totalTasks ?? 0} done
          </div>
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
            <div
              style={{ width: `${taskPct}%` }}
              className="h-full bg-[var(--accent)] transition-all"
            />
          </div>
        </div>
      </div>

      {/* Main Content View */}
      <div className="flex-1 overflow-auto p-4">
        {filteredRecords.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Table2 className="h-8 w-8 text-[var(--text-muted)] opacity-50" />
            <p className="text-xs text-[var(--text-muted)]">
              No notes found in this view. Create a new entry or pick a customizable Finance/Task template.
            </p>
            <button
              type="button"
              onClick={() => setTemplateModalOpen(true)}
              className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white"
            >
              Choose Starter Template
            </button>
          </div>
        ) : viewMode === "table" ? (
          <div className="overflow-x-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-tertiary)] text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                  <th className="px-3 py-2.5">Note</th>
                  <th className="px-2.5 py-2.5">Status</th>
                  <th className="px-2.5 py-2.5">Date</th>
                  <th className="px-2.5 py-2.5">Type</th>
                  <th className="px-2.5 py-2.5">Category</th>
                  <th className="px-2.5 py-2.5">Budget ($)</th>
                  <th className="px-2.5 py-2.5">Amount ($)</th>
                  <th className="px-2.5 py-2.5">Tasks</th>
                  <th className="px-2.5 py-2.5">Files / Color</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {filteredRecords.map((rec) => {
                  const fm = rec.frontmatter ?? {};
                  const rowColor = typeof fm.textColor === "string" ? fm.textColor : "";
                  const atts = Array.isArray(fm.attachments)
                    ? (fm.attachments as string[])
                    : [];
                  const icon = typeof fm.icon === "string" ? fm.icon : "📄";
                  return (
                    <React.Fragment key={rec.path}>
                      <tr className="hover:bg-[var(--bg-tertiary)]/50">
                        <td className="px-3 py-2">
                          {renamingRecPath === rec.path ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const trimmed = renameRecInput.trim();
                                setRenamingRecPath(null);
                                if (!trimmed) return;
                                const parts = rec.path.split("/");
                                parts.pop();
                                const prefix = parts.length > 0 ? `${parts.join("/")}/` : "";
                                const withExt = trimmed.toLowerCase().endsWith(".md")
                                  ? trimmed
                                  : `${trimmed}.md`;
                                const nextPath = trimmed.includes("/")
                                  ? withExt
                                  : `${prefix}${withExt}`;
                                if (nextPath !== rec.path) {
                                  await renameOrMove(rec.path, nextPath);
                                  await loadData();
                                }
                              }}
                              className="flex items-center gap-1"
                            >
                              <input
                                autoFocus
                                value={renameRecInput}
                                onChange={(e) => setRenameRecInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") setRenamingRecPath(null);
                                }}
                                className="w-36 rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-xs outline-none ring-1 ring-[var(--accent)]"
                              />
                              <button
                                type="submit"
                                className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-white"
                              >
                                OK
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openNote(rec.path)}
                                style={rowColor ? { color: rowColor } : undefined}
                                className="flex items-center gap-1.5 font-medium hover:underline"
                              >
                                <span>{icon}</span>
                                <span className="max-w-44 truncate">{rec.title}</span>
                                <ExternalLink className="h-3 w-3 opacity-40" />
                              </button>
                              <button
                                type="button"
                                title="Rename note file"
                                onClick={() => {
                                  const fname = rec.path.split("/").pop() ?? rec.path;
                                  setRenamingRecPath(rec.path);
                                  setRenameRecInput(fname.replace(/\.md$/i, ""));
                                }}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <select
                            value={String(fm.status ?? "To Do")}
                            onChange={(e) =>
                              updateField(rec, "status", e.target.value)
                            }
                            className="rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          >
                            {STATUS_COLUMNS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2">
                          <input
                            type="date"
                            value={String(fm.date ?? "")}
                            onChange={(e) =>
                              updateField(rec, "date", e.target.value)
                            }
                            className="rounded bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          />
                        </td>
                        <td className="px-2.5 py-2">
                          <select
                            value={String(fm.dateType ?? "note")}
                            onChange={(e) =>
                              updateField(rec, "dateType", e.target.value)
                            }
                            className="rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          >
                            {DATE_TYPES.map((dt) => (
                              <option key={dt} value={dt}>
                                {dt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2">
                          <select
                            value={String(fm.category ?? "General")}
                            onChange={(e) =>
                              updateField(rec, "category", e.target.value)
                            }
                            className="rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-2">
                          <input
                            type="number"
                            defaultValue={Number(fm.budget ?? 0)}
                            onBlur={(e) =>
                              updateField(
                                rec,
                                "budget",
                                parseFloat(e.target.value || "0")
                              )
                            }
                            className="w-20 rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          />
                        </td>
                        <td className="px-2.5 py-2">
                          <input
                            type="number"
                            defaultValue={Number(fm.amount ?? 0)}
                            onBlur={(e) =>
                              updateField(
                                rec,
                                "amount",
                                parseFloat(e.target.value || "0")
                              )
                            }
                            className="w-20 rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
                          />
                        </td>
                        <td className="px-2.5 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTasksPath(
                                expandedTasksPath === rec.path ? null : rec.path
                              )
                            }
                            className="rounded bg-[var(--bg-primary)] px-2 py-1 text-[11px] ring-1 ring-[var(--border-color)] hover:ring-[var(--accent)]"
                          >
                            {rec.tasksDone}/{rec.tasksTotal}
                          </button>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex items-center gap-1.5">
                            <label
                              title="Attach file or image"
                              className="inline-flex cursor-pointer items-center gap-1 rounded bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] ring-1 ring-[var(--border-color)] hover:ring-[var(--accent)]"
                            >
                              <Paperclip className="h-3 w-3" />
                              <span>{atts.length}</span>
                              <input
                                type="file"
                                onChange={(e) => handleAttachFileToRecord(rec, e)}
                                className="hidden"
                              />
                            </label>
                            <div className="flex items-center gap-0.5">
                              {ROW_TEXT_COLORS.map((c) => (
                                <button
                                  key={c.label}
                                  type="button"
                                  title={`Text color: ${c.label}`}
                                  onClick={() =>
                                    updateField(rec, "textColor", c.value)
                                  }
                                  style={{
                                    backgroundColor: c.value || "#6D7872",
                                  }}
                                  className={`h-3.5 w-3.5 rounded-full ${
                                    rowColor === c.value
                                      ? "ring-2 ring-white"
                                      : "opacity-75 hover:opacity-100"
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                      {expandedTasksPath === rec.path && (
                        <tr>
                          <td
                            colSpan={9}
                            className="bg-[var(--bg-primary)] px-5 py-3"
                          >
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                                Tasks & Attachments for {rec.title}
                              </span>
                              {atts.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {atts.map((a) => (
                                    <span
                                      key={a}
                                      className="inline-flex items-center gap-1 rounded bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px]"
                                    >
                                      <ImageIcon className="h-3 w-3 text-[var(--accent)]" />
                                      {a.split("/").pop()}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            {rec.tasks.length === 0 ? (
                              <span className="text-xs text-[var(--text-muted)]">
                                No checklist items in this note.
                              </span>
                            ) : (
                              <div className="space-y-1">
                                {rec.tasks.map((t) => (
                                  <label
                                    key={t.taskIndex}
                                    className="flex cursor-pointer items-center gap-2 text-xs"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={t.checked}
                                      onChange={() =>
                                        handleToggleTaskInDb(
                                          rec.path,
                                          t.taskIndex
                                        )
                                      }
                                      className="accent-[var(--accent)]"
                                    />
                                    <span
                                      className={
                                        t.checked
                                          ? "line-through text-[var(--text-muted)]"
                                          : ""
                                      }
                                    >
                                      {t.text}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : viewMode === "board" ? (
          <div className="grid h-full grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {STATUS_COLUMNS.map((col) => {
              const colCards = filteredRecords.filter(
                (r) => String(r.frontmatter?.status ?? "To Do") === col
              );
              return (
                <div
                  key={col}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={async () => {
                    if (!draggedCardPath) return;
                    const rec = filteredRecords.find(
                      (r) => r.path === draggedCardPath
                    );
                    setDraggedCardPath(null);
                    if (rec) await updateField(rec, "status", col);
                  }}
                  className="flex flex-col rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2.5"
                >
                  <div className="mb-2.5 flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {col}{" "}
                      <span className="ml-1 rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {colCards.length}
                      </span>
                    </span>
                    <button
                      type="button"
                      title={`Add card to ${col}`}
                      onClick={() => handleQuickCreateInStatus(col)}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--accent)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex-1 space-y-2 overflow-y-auto">
                    {colCards.map((rec) => {
                      const fm = rec.frontmatter ?? {};
                      const rowColor =
                        typeof fm.textColor === "string" ? fm.textColor : "";
                      const atts = Array.isArray(fm.attachments)
                        ? (fm.attachments as string[])
                        : [];
                      const firstImg = atts.find((a) => attachmentPreviews[a]);
                      return (
                        <div
                          key={rec.path}
                          draggable
                          onDragStart={() => setDraggedCardPath(rec.path)}
                          onClick={() => openNote(rec.path)}
                          className="cursor-pointer rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-2.5 transition hover:border-[var(--accent)]"
                        >
                          {firstImg && (
                            <img
                              src={attachmentPreviews[firstImg]}
                              alt=""
                              className="mb-2 h-24 w-full rounded object-cover"
                            />
                          )}
                          <div
                            style={rowColor ? { color: rowColor } : undefined}
                            className="text-xs font-semibold text-[var(--text-primary)]"
                          >
                            {typeof fm.icon === "string" ? `${fm.icon} ` : ""}
                            {rec.title}
                          </div>
                          {rec.excerpt && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                              {rec.excerpt}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                            {fm.date ? (
                              <span className="rounded bg-[var(--crimson-soft)] px-1.5 py-0.5 text-[#E04F5F]">
                                {String(fm.date)}
                              </span>
                            ) : null}
                            {Number(fm.amount ?? 0) > 0 && (
                              <span className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[#D49A3A]">
                                ${String(fm.amount)}
                              </span>
                            )}
                            {rec.tasksTotal > 0 && (
                              <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent)]">
                                {rec.tasksDone}/{rec.tasksTotal} tasks
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRecords.map((rec) => {
              const fm = rec.frontmatter ?? {};
              const rowColor =
                typeof fm.textColor === "string" ? fm.textColor : "";
              const atts = Array.isArray(fm.attachments)
                ? (fm.attachments as string[])
                : [];
              const firstImg = atts.find((a) => attachmentPreviews[a]);
              return (
                <div
                  key={rec.path}
                  onClick={() => openNote(rec.path)}
                  className="cursor-pointer overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] transition hover:border-[var(--accent)]"
                >
                  {firstImg ? (
                    <img
                      src={attachmentPreviews[firstImg]}
                      alt=""
                      className="h-32 w-full object-cover"
                    />
                  ) : (
                    <div className="h-12 w-full bg-gradient-to-r from-[#163628] via-[#202424] to-[#2F161A]" />
                  )}
                  <div className="p-3.5">
                    <div
                      style={rowColor ? { color: rowColor } : undefined}
                      className="text-sm font-semibold text-[var(--text-primary)]"
                    >
                      {typeof fm.icon === "string" ? `${fm.icon} ` : ""}
                      {rec.title}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">
                      {rec.excerpt || "No preview text"}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                        {String(fm.status ?? "To Do")}
                      </span>
                      {Number(fm.amount ?? 0) > 0 && (
                        <span className="rounded bg-[var(--bg-primary)] px-2 py-0.5 text-[#D49A3A]">
                          ${String(fm.amount)}
                        </span>
                      )}
                      {rec.tasksTotal > 0 && (
                        <span className="rounded bg-[var(--bg-primary)] px-2 py-0.5 text-[var(--text-secondary)]">
                          {rec.tasksDone}/{rec.tasksTotal} tasks
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Customizable Template Modal */}
      {templateModalOpen && (
        <div
          onClick={() => setTemplateModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Palette className="h-4 w-4 text-[var(--accent)]" />
                <span>Choose & Customize Template</span>
              </div>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {STARTER_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setChosenTpl(t);
                    setTplBody(renderStarterTemplate(t, tplTitle));
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-xs border transition ${
                    chosenTpl.id === t.id
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                  }`}
                >
                  {t.icon} {t.name}
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                Entry Title
              </label>
              <input
                value={tplTitle}
                onChange={(e) => {
                  setTplTitle(e.target.value);
                  setTplBody(renderStarterTemplate(chosenTpl, e.target.value));
                }}
                className="w-full rounded-md bg-[var(--bg-primary)] px-3 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                Customize Template Markdown & Properties
              </label>
              <textarea
                rows={10}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-primary)] p-3 font-mono text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={saveAsVaultTemplate}
                  onChange={(e) => setSaveAsVaultTemplate(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Also save customized template to {settings.templatesFolder}/
              </label>
              <button
                type="button"
                onClick={handleCreateFromCustomTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                <FilePlus className="h-3.5 w-3.5" /> Create Entry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
