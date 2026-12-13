import React, { useEffect, useMemo, useState } from "react";
import {
  Bell,
  Calendar as CalendarIcon,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { CalendarEntry, ReminderItem } from "../types/nexus";

interface DateTypeMeta {
  id: string;
  label: string;
  icon: string;
  badgeClass: string;
}

const DATE_TYPES: DateTypeMeta[] = [
  {
    id: "birthday",
    label: "Birthday",
    icon: "🎂",
    badgeClass: "border-[#D49A3A]/50 bg-[#D49A3A]/15 text-[#F3C06B]",
  },
  {
    id: "payment",
    label: "Payment Due",
    icon: "💳",
    badgeClass: "border-[#C93B4B]/60 bg-[#C93B4B]/18 text-[#F28490]",
  },
  {
    id: "deadline",
    label: "Deadline",
    icon: "⏰",
    badgeClass: "border-[#E04F5F]/50 bg-[#E04F5F]/15 text-[#F28490]",
  },
  {
    id: "meeting",
    label: "Meeting",
    icon: "📅",
    badgeClass: "border-[#2E7D5B]/50 bg-[#2E7D5B]/18 text-[#5BD19A]",
  },
  {
    id: "reminder",
    label: "Reminder",
    icon: "🔔",
    badgeClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  {
    id: "daily",
    label: "Daily Note",
    icon: "📓",
    badgeClass: "border-[#2E7D5B]/40 bg-[#2E7D5B]/12 text-[#7CC9A7]",
  },
  {
    id: "note",
    label: "Note",
    icon: "📝",
    badgeClass: "border-[var(--border-color)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]",
  },
];

function getTypeMeta(typeId: string): DateTypeMeta {
  return DATE_TYPES.find((d) => d.id === typeId) ?? DATE_TYPES[DATE_TYPES.length - 1];
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const CalendarView: React.FC = () => {
  const {
    fileTree,
    settings,
    openNote,
    createNote,
    toggleTaskCheckbox,
    setToast,
  } = useNexusStore();

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [viewMode, setViewMode] = useState<"month" | "week" | "agenda">("month");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);

  // Quick-create event form
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState("payment");
  const [newTime, setNewTime] = useState("");
  const [newAmount, setNewAmount] = useState("");

  // Quick-create reminder form
  const [remTitle, setRemTitle] = useState("");
  const [remTime, setRemTime] = useState("09:00");
  const [remRecurrence, setRemRecurrence] = useState<
    "none" | "daily" | "weekly" | "monthly"
  >("none");

  const loadEntries = async () => {
    setLoading(true);
    try {
      const [list, remList] = await Promise.all([
        nexusApi.getCalendarEntries(),
        nexusApi.listReminders(true),
      ]);
      setEntries(list);
      setReminders(remList);
    } catch (e) {
      console.error("Failed loading calendar", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEntries();
  }, [fileTree]);

  const filteredEntries = useMemo(() => {
    if (typeFilter === "all") return entries;
    return entries.filter((e) => e.dateType === typeFilter);
  }, [entries, typeFilter]);

  // Match entries for a calendar date (birthdays recur yearly by MM-DD!)
  const entriesForDate = (iso: string): CalendarEntry[] => {
    const mmdd = iso.slice(5, 10);
    return filteredEntries.filter((e) => {
      if (e.dateType === "birthday") {
        return e.date.slice(5, 10) === mmdd;
      }
      return e.date === iso;
    });
  };

  const monthGridDays = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay(); // 0 = Sun
    const start = new Date(year, month, 1 - startOffset);
    const days: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      days.push({
        iso: toIsoDate(d),
        dayNum: d.getDate(),
        inMonth: d.getMonth() === month,
      });
    }
    return days;
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const base = new Date(`${selectedDate}T00:00:00`);
    const dayOfWeek = base.getDay();
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - dayOfWeek);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return {
        iso: toIsoDate(d),
        label: d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
      };
    });
  }, [selectedDate]);

  const unpaidPaymentsTotal = useMemo(() => {
    return entries
      .filter((e) => e.dateType === "payment" && !e.paid)
      .reduce((acc, e) => acc + (e.amount ?? 0), 0);
  }, [entries]);

  const handleOpenOrCreateDailyForDate = async (iso: string) => {
    const folder = settings.dailyNotesFolder.trim().replace(/^\/|\/$/g, "");
    const target = folder ? `${folder}/${iso}.md` : `${iso}.md`;
    try {
      await nexusApi.readNote(target);
      await openNote(target);
    } catch {
      await createNote(
        target,
        `---\ndate: "${iso}"\ndateType: "daily"\ntags: [daily]\n---\n\n# ${iso}\n\n## Tasks\n- [ ] \n\n## Notes\n\n`
      );
      await loadEntries();
    }
  };

  const handleQuickCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const meta = getTypeMeta(newType);
    const safeTitle = title.replace(/[<>:"/\\|?*]/g, "-");
    const folder = newType === "payment" ? "Finance" : "Events";
    const path = `${folder}/${selectedDate} - ${safeTitle}.md`;
    const amtNum = parseFloat(newAmount || "0");

    const lines = [
      "---",
      `title: "${title.replace(/"/g, '\\"')}"`,
      `icon: "${meta.icon}"`,
      `date: "${selectedDate}"`,
      `dateType: "${newType}"`,
    ];
    if (newTime.trim()) lines.push(`eventTime: "${newTime.trim()}"`);
    if (newType === "payment") {
      lines.push(`category: "Expense"`);
      lines.push(`amount: ${isNaN(amtNum) ? 0 : amtNum}`);
      lines.push(`paid: false`);
    } else if (!isNaN(amtNum) && amtNum > 0) {
      lines.push(`amount: ${amtNum}`);
    }
    lines.push(`status: "To Do"`);
    lines.push(`tags: [${newType}]`);
    lines.push("---", "", `# ${meta.icon} ${title}`, "", `- **Date:** ${selectedDate}`);
    if (newTime.trim()) lines.push(`- **Time:** ${newTime.trim()}`);
    if (!isNaN(amtNum) && amtNum > 0) lines.push(`- **Amount:** $${amtNum}`);
    lines.push("", "## Checklist", "- [ ] Follow up", "");

    await createNote(path, lines.join("\n"));
    setNewTitle("");
    setNewTime("");
    setNewAmount("");
    await loadEntries();
    setToast(`Scheduled ${meta.label}: ${title}`);
  };

  const handleTogglePaid = async (entry: CalendarEntry) => {
    const doc = await nexusApi.readNote(entry.path);
    const nextFm = { ...(doc.frontmatter ?? {}), paid: !entry.paid };
    await nexusApi.updateFrontmatter(entry.path, nextFm);
    await loadEntries();
  };

  const handleDropOnDate = async (targetIso: string) => {
    if (!draggedPath) return;
    const p = draggedPath;
    setDraggedPath(null);
    await nexusApi.rescheduleNoteDate(p, targetIso);
    await loadEntries();
    setToast(`Rescheduled to ${targetIso}`);
  };

  const remindersForDate = (iso: string): ReminderItem[] => {
    return reminders.filter((r) => {
      const dueDate = r.dueAt.slice(0, 10);
      if (dueDate === iso) return true;
      if (r.completed || iso < dueDate) return false;
      if (r.recurrence === "daily") return true;
      if (r.recurrence === "weekly") {
        return (
          new Date(`${dueDate}T00:00:00`).getDay() ===
          new Date(`${iso}T00:00:00`).getDay()
        );
      }
      if (r.recurrence === "monthly") {
        return dueDate.slice(8, 10) === iso.slice(8, 10);
      }
      return false;
    });
  };

  const pendingRemindersCount = useMemo(
    () => reminders.filter((r) => !r.completed).length,
    [reminders]
  );

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = remTitle.trim();
    if (!title) return;
    const dueAt = remTime.trim() ? `${selectedDate} ${remTime.trim()}` : selectedDate;
    await nexusApi.createReminder(
      title,
      null,
      dueAt,
      remRecurrence
    );
    setRemTitle("");
    const remList = await nexusApi.listReminders(true);
    setReminders(remList);
    setToast(`Reminder saved for ${selectedDate}`);
  };

  const handleToggleReminder = async (id: string) => {
    await nexusApi.toggleReminder(id);
    const remList = await nexusApi.listReminders(true);
    setReminders(remList);
  };

  const handleDeleteReminder = async (id: string) => {
    await nexusApi.deleteReminder(id);
    setReminders((prev) => prev.filter((r) => r.id !== id));
    setToast("Reminder deleted");
  };

  const selectedDayEntries = entriesForDate(selectedDate);
  const selectedDayReminders = remindersForDate(selectedDate);

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-primary)]">
      {/* Main Calendar Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-[#C93B4B]" />
            <span className="text-sm font-semibold">
              {cursorDate.toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
            </span>
            <div className="flex items-center gap-1 ml-2">
              <button
                type="button"
                onClick={() =>
                  setCursorDate(
                    new Date(cursorDate.getFullYear(), cursorDate.getMonth() - 1, 1)
                  )
                }
                className="rounded p-1 hover:bg-[var(--bg-tertiary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCursorDate(new Date());
                  setSelectedDate(todayIso);
                }}
                className="rounded border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-0.5 text-xs hover:border-[var(--accent)]"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorDate(
                    new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 1)
                  )
                }
                className="rounded p-1 hover:bg-[var(--bg-tertiary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
              <Bell className="h-3 w-3" /> {pendingRemindersCount} Reminders
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--crimson-soft)] px-2.5 py-1 text-[11px] font-medium text-[#F28490]">
              <CreditCard className="h-3 w-3" /> Unpaid Bills: ${unpaidPaymentsTotal.toFixed(2)}
            </span>

            <div className="flex rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-[11px]">
              {(["month", "week", "agenda"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`rounded px-2.5 py-1 capitalize ${
                    viewMode === m
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={loadEntries}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Date Type Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/60 px-4 py-2 text-[11px]">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className={`rounded-full px-2.5 py-0.5 border transition ${
              typeFilter === "all"
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                : "border-[var(--border-color)] text-[var(--text-muted)]"
            }`}
          >
            All ({entries.length})
          </button>
          {DATE_TYPES.map((dt) => {
            const count = entries.filter((e) => e.dateType === dt.id).length;
            return (
              <button
                key={dt.id}
                type="button"
                onClick={() => setTypeFilter(dt.id)}
                className={`rounded-full px-2.5 py-0.5 border transition ${
                  typeFilter === dt.id
                    ? dt.badgeClass
                    : "border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {dt.icon} {dt.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Calendar Body */}
        <div className="flex-1 overflow-auto p-3">
          {viewMode === "month" && (
            <div className="flex h-full min-h-[520px] flex-col rounded-xl border border-[var(--border-color)] overflow-hidden">
              <div className="grid grid-cols-7 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] text-center text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid flex-1 grid-cols-7 grid-rows-6 divide-x divide-y divide-[var(--border-color)]">
                {monthGridDays.map((cell) => {
                  const dayEvents = entriesForDate(cell.iso);
                  const dayReminders = remindersForDate(cell.iso).filter(
                    (r) => !r.completed
                  );
                  const isToday = cell.iso === todayIso;
                  const isSelected = cell.iso === selectedDate;
                  return (
                    <div
                      key={cell.iso}
                      onClick={() => setSelectedDate(cell.iso)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropOnDate(cell.iso)}
                      className={`flex min-h-20 flex-col p-1.5 transition cursor-pointer ${
                        isSelected
                          ? "bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent)]"
                          : cell.inMonth
                          ? "bg-[var(--bg-primary)] hover:bg-[var(--bg-secondary)]"
                          : "bg-[var(--bg-secondary)]/40 opacity-60"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                            isToday
                              ? "bg-[#C93B4B] text-white"
                              : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                        <div className="flex items-center gap-1">
                          {dayReminders.length > 0 && (
                            <span
                              title={`${dayReminders.length} reminder(s)`}
                              className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1 text-[9px] font-semibold text-[var(--accent)]"
                            >
                              🔔 {dayReminders.length}
                            </span>
                          )}
                          {dayEvents.length > 0 && (
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {dayEvents.length}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="mt-1 space-y-0.5 overflow-y-auto">
                        {dayEvents.slice(0, 3).map((ev) => {
                          const meta = getTypeMeta(ev.dateType);
                          return (
                            <div
                              key={ev.path}
                              draggable={ev.dateType !== "birthday"}
                              onDragStart={() => setDraggedPath(ev.path)}
                              onClick={(e) => {
                                e.stopPropagation();
                                openNote(ev.path);
                              }}
                              className={`truncate rounded border px-1.5 py-0.5 text-[10px] ${meta.badgeClass}`}
                            >
                              {ev.icon || meta.icon} {ev.title}
                              {ev.dateType === "payment" && ev.amount
                                ? ` ($${ev.amount})`
                                : ""}
                            </div>
                          );
                        })}
                        {dayEvents.length > 3 && (
                          <div className="text-[10px] text-[var(--text-muted)] pl-1">
                            +{dayEvents.length - 3} more
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewMode === "week" && (
            <div className="grid h-full grid-cols-1 sm:grid-cols-7 gap-2">
              {weekDays.map((wd) => {
                const dayEvents = entriesForDate(wd.iso);
                const isToday = wd.iso === todayIso;
                return (
                  <div
                    key={wd.iso}
                    onClick={() => setSelectedDate(wd.iso)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropOnDate(wd.iso)}
                    className={`flex flex-col rounded-xl border p-2.5 ${
                      isToday
                        ? "border-[#C93B4B] bg-[var(--bg-secondary)]"
                        : "border-[var(--border-color)] bg-[var(--bg-secondary)]"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-[var(--border-color)] pb-1.5 text-xs font-semibold">
                      <span className={isToday ? "text-[#F28490]" : ""}>
                        {wd.label}
                      </span>
                    </div>
                    <div className="flex-1 space-y-1.5 overflow-y-auto">
                      {dayEvents.map((ev) => {
                        const meta = getTypeMeta(ev.dateType);
                        return (
                          <div
                            key={ev.path}
                            onClick={(e) => {
                              e.stopPropagation();
                              openNote(ev.path);
                            }}
                            className={`cursor-pointer rounded-lg border p-2 text-xs ${meta.badgeClass}`}
                          >
                            <div className="font-semibold">
                              {ev.icon || meta.icon} {ev.title}
                            </div>
                            {ev.eventTime && (
                              <div className="mt-0.5 flex items-center gap-1 text-[10px] opacity-80">
                                <Clock className="h-3 w-3" /> {ev.eventTime}
                              </div>
                            )}
                            {ev.amount && (
                              <div className="mt-0.5 text-[10px] font-semibold">
                                ${ev.amount} {ev.paid ? "· Paid" : "· Due"}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {viewMode === "agenda" && (
            <div className="mx-auto max-w-3xl space-y-2.5">
              {filteredEntries.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  No scheduled notes, birthdays, or payments yet. Use the right panel to add one!
                </div>
              ) : (
                filteredEntries.map((ev) => {
                  const meta = getTypeMeta(ev.dateType);
                  const isOverdue =
                    ev.date < todayIso &&
                    ev.dateType === "payment" &&
                    !ev.paid;
                  return (
                    <div
                      key={ev.path}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                        isOverdue
                          ? "border-[#C93B4B] bg-[#C93B4B]/10"
                          : "border-[var(--border-color)] bg-[var(--bg-secondary)]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-xl">{ev.icon || meta.icon}</span>
                        <div>
                          <button
                            type="button"
                            onClick={() => openNote(ev.path)}
                            className="flex items-center gap-1.5 text-sm font-semibold hover:underline"
                          >
                            <span>{ev.title}</span>
                            <ExternalLink className="h-3 w-3 opacity-50" />
                          </button>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            <span>{ev.date}</span>
                            {ev.eventTime && <span>· {ev.eventTime}</span>}
                            <span className={`rounded border px-1.5 py-0 text-[10px] ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {ev.dateType === "payment" && (
                          <button
                            type="button"
                            onClick={() => handleTogglePaid(ev)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                              ev.paid
                                ? "bg-[#2E7D5B]/20 text-[#5BD19A]"
                                : "bg-[#C93B4B] text-white"
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {ev.paid
                              ? `Paid ($${ev.amount ?? 0})`
                              : `Mark Paid ($${ev.amount ?? 0})`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Selected Day Inspector & Event Scheduler */}
      <aside className="flex w-80 shrink-0 flex-col border-l border-[var(--border-color)] bg-[var(--bg-secondary)]">
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-4 py-3">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {selectedDate}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {selectedDayEntries.length} item(s) scheduled
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleOpenOrCreateDailyForDate(selectedDate)}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <CalendarDays className="h-3 w-3" /> Daily Note
          </button>
        </div>

        {/* Add Event / Birthday / Payment Form */}
        <form
          onSubmit={handleQuickCreateEvent}
          className="space-y-2 border-b border-[var(--border-color)] p-3"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Schedule on {selectedDate}
          </div>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Title (e.g. Mom's Birthday, Rent Payment)..."
            className="w-full rounded-md bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
              className="rounded-md bg-[var(--bg-primary)] px-2 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
            >
              {DATE_TYPES.map((dt) => (
                <option key={dt.id} value={dt.id}>
                  {dt.icon} {dt.label}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="rounded-md bg-[var(--bg-primary)] px-2 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
            />
          </div>
          {(newType === "payment" || newType === "birthday") && (
            <input
              type="number"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder={
                newType === "payment" ? "Payment amount ($)" : "Gift budget ($)"
              }
              className="w-full rounded-md bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs outline-none ring-1 ring-[var(--border-color)]"
            />
          )}
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-[var(--accent)] py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> Add to Calendar
          </button>
        </form>

        {/* Reminders Quick-Add & List */}
        <div className="border-b border-[var(--border-color)] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Bell className="h-3 w-3 text-[var(--accent)]" /> Reminders ({selectedDayReminders.length})
            </span>
          </div>
          <form onSubmit={handleCreateReminder} className="space-y-1.5">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Quick reminder title..."
              className="w-full rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
            />
            <div className="grid grid-cols-3 gap-1">
              <input
                type="time"
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                className="rounded-md bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
              />
              <select
                value={remRecurrence}
                onChange={(e) =>
                  setRemRecurrence(
                    e.target.value as "none" | "daily" | "weekly" | "monthly"
                  )
                }
                className="rounded-md bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
              >
                <option value="none">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-md bg-[var(--accent)]/90 px-2 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent)]"
              >
                <Plus className="h-3 w-3" /> Remind
              </button>
            </div>
          </form>

          {selectedDayReminders.length > 0 && (
            <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
              {selectedDayReminders.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-1.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleReminder(r.id)}
                    title={r.completed ? "Mark incomplete" : "Mark completed"}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      r.completed
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                        : "border-[var(--border-color)]"
                    }`}
                  >
                    {r.completed && <Check className="h-2.5 w-2.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate font-medium ${
                        r.completed
                          ? "line-through text-[var(--text-muted)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {r.title}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {r.dueAt.slice(11) || "All day"}
                      {r.recurrence !== "none" ? ` · ${r.recurrence}` : ""}
                    </div>
                  </div>
                  {r.notePath && (
                    <button
                      type="button"
                      title={`Open ${r.notePath}`}
                      onClick={() => openNote(r.notePath!)}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--accent)]"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Delete reminder"
                    onClick={() => handleDeleteReminder(r.id)}
                    className="rounded p-1 text-[var(--text-muted)] hover:text-[#F28490]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Events & Checklists on Selected Day */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {selectedDayEntries.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              Nothing scheduled for {selectedDate}.
            </p>
          ) : (
            selectedDayEntries.map((ev) => {
              const meta = getTypeMeta(ev.dateType);
              return (
                <div
                  key={ev.path}
                  className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openNote(ev.path)}
                      className="text-left text-xs font-semibold text-[var(--text-primary)] hover:underline"
                    >
                      {ev.icon || meta.icon} {ev.title}
                    </button>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  {ev.dateType === "payment" && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#D49A3A]">
                        Amount: ${ev.amount ?? 0}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTogglePaid(ev)}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          ev.paid
                            ? "bg-[#2E7D5B]/20 text-[#5BD19A]"
                            : "bg-[#C93B4B] text-white"
                        }`}
                      >
                        {ev.paid ? "Paid" : "Mark Paid"}
                      </button>
                    </div>
                  )}

                  {ev.tasks.length > 0 && (
                    <div className="space-y-1 border-t border-[var(--border-color)] pt-2">
                      {ev.tasks.map((t) => (
                        <label
                          key={t.taskIndex}
                          className="flex cursor-pointer items-center gap-2 text-[11px]"
                        >
                          <input
                            type="checkbox"
                            checked={t.checked}
                            onChange={async () => {
                              await toggleTaskCheckbox(ev.path, t.taskIndex);
                              await loadEntries();
                            }}
                            className="accent-[var(--accent)]"
                          />
                          <span
                            className={
                              t.checked
                                ? "line-through text-[var(--text-muted)]"
                                : "text-[var(--text-secondary)]"
                            }
                          >
                            {t.text}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
