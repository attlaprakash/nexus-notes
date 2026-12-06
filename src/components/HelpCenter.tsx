import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  Copy,
  FilePlus,
  GitFork,
  HelpCircle,
  Keyboard,
  Search,
  Sparkles,
} from "lucide-react";
import { useNexusStore } from "../store/useNexusStore";

interface HelpArticle {
  id: string;
  title: string;
  category: string;
  summary: string;
  sections: Array<{
    heading: string;
    body: string;
    exampleMarkdown?: string;
  }>;
}

const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "quick-start",
    title: "1. Quick Start Guide (5-Minute Tour)",
    category: "Basics",
    summary:
      "Learn how Nexus Notes stores your files locally, how the workspace is organized, and how to create your first note.",
    sections: [
      {
        heading: "Where your notes live",
        body: "All notes are saved as standard Markdown (.md) files inside your local vault folder (default: Documents/NexusNotesVault). You can switch vault folders anytime using the folder button in the top bar.",
      },
      {
        heading: "Navigating the Workspace",
        body: "Use the left ribbon to switch between Files, Full-Text Search, Bookmarks, Tags, Home Hub, Calendar, Vault Database, Knowledge Graph, and Help. Use the right sidebar for Backlinks, Document Outline, YAML Properties, and Local Graph.",
      },
      {
        heading: "Three Editor Modes",
        body: "Switch between Source (raw Markdown), Live (rich styled Markdown while typing), and Reading (rendered view with clickable checkboxes, embeds, and callouts) using the top toolbar or Ctrl+E.",
      },
    ],
  },
  {
    id: "slash-and-colors",
    title: "2. Writing, Text Colors & '/' Slash Commands",
    category: "Editor",
    summary:
      "Use Notion-style slash commands, custom text colors, highlights, callouts, and collapsible toggles.",
    sections: [
      {
        heading: "Slash Commands (/)",
        body: "Type '/' anywhere in the editor to open the quick block menu. Insert Headings, Checklists, Callouts, Toggles, Code Blocks, Tables, Dividers, or Today's Date without memorizing Markdown syntax.",
      },
      {
        heading: "Custom Text Colors & Callouts",
        body: "Use the color picker in the editor toolbar (or slash menu) to highlight text or tint words in Forest Green, Crimson Red, Amber, or custom colors. Callouts use portable Obsidian syntax:",
        exampleMarkdown: `> [!info] Key Takeaway\n> You can use [!info], [!tip], [!warning], and [!danger] callouts.\n\n<details>\n<summary>Click to expand toggle</summary>\nHidden details inside a collapsible toggle!\n</details>`,
      },
    ],
  },
  {
    id: "linking-backlinks",
    title: "3. Connecting Notes with [[Wikilinks]] & Backlinks",
    category: "Knowledge Graph",
    summary:
      "Link ideas together automatically and keep references intact when you rename notes.",
    sections: [
      {
        heading: "Wikilinks, Aliases & Embeds",
        body: "Type '[[' to get instant autocomplete for notes in your vault. Ctrl+Click (or click in Reading Mode) to jump to the target note—or automatically create it if it doesn't exist yet.",
        exampleMarkdown: `- Basic link: [[Project Roadmap]]\n- Custom label: [[Project Roadmap|our Q1 plan]]\n- Jump to heading: [[Project Roadmap#Milestones]]\n- Embed note or image: ![[Architecture Diagram]]\n- Tag anywhere: #planning #urgent`,
      },
      {
        heading: "Automatic Rename Sync",
        body: "When you rename or move a note in the File Explorer, Nexus Notes automatically updates every [[link]] pointing to it across your entire vault.",
      },
    ],
  },
  {
    id: "notion-databases",
    title: "4. Notion-Style Pages, Finance & Task Databases",
    category: "Notion Features",
    summary:
      "Add cover banners and page icons, attach files/images, and view any folder as a Table, Kanban Board, or Gallery with finance & task totals.",
    sections: [
      {
        heading: "Page Icons, Covers & Width",
        body: "Click 'Add Icon' or 'Add Cover' at the top of any note to personalize it. Use the page menu to toggle Readable Width vs Full Width, Serif/Sans/Mono font, or Read-Only Lock.",
      },
      {
        heading: "Folder Databases (Table, Board, Gallery)",
        body: "Right-click any folder in the Explorer and select 'Open as Database / Board' (or click the Table icon in the left ribbon for the whole vault). Edit Status, Priority, Date, Budget, and Amount inline—or drag cards across Kanban columns to update YAML frontmatter automatically.",
      },
      {
        heading: "Finance & Daily Task Calculations",
        body: "Add numeric 'budget' and 'amount' properties (or use the Finance & Expense template) to see automatic Budget, Spent, and Remaining Balance totals. Task completion percentages are also calculated live across notes in the database.",
      },
    ],
  },
  {
    id: "calendar-events",
    title: "5. Calendar, Birthdays, Payments & Reminders",
    category: "Calendar",
    summary:
      "Plan your schedule in Month, Week, and Agenda views with dedicated date types and drag-to-reschedule.",
    sections: [
      {
        heading: "Date Types",
        body: "Assign a dateType in any note's properties (or directly when creating an event on the Calendar): Birthday 🎂 (highlights annually), Payment 💳 (shows amount due in Crimson), Deadline ⏰, Meeting 📅, Reminder 🔔, or Daily Note 📓.",
      },
      {
        heading: "Drag & Drop Rescheduling",
        body: "Drag any note or payment chip from one day to another in Month view to update its date on disk. Check off due tasks directly inside the Agenda or Week view.",
      },
    ],
  },
  {
    id: "graph-canvas-search",
    title: "6. Knowledge Graph, Infinite Canvas & Tantivy Search",
    category: "Tools",
    summary:
      "Explore relationships visually with D3.js, brainstorm on infinite boards, and search instantly.",
    sections: [
      {
        heading: "Global & Local Graph",
        body: "Open the Global Graph to see your whole vault, filter by tag/folder, hide orphan notes, or hover nodes to highlight neighbors. Use the right sidebar Local Graph tab to inspect 1–4 hops around the current note.",
      },
      {
        heading: "Infinite Canvas & Search",
        body: "Create .canvas files from the File Explorer to arrange text cards, note cards, images, and web links spatially. Press Ctrl+Shift+F (or use Search in the left sidebar) for Tantivy fuzzy and exact-phrase search.",
      },
    ],
  },
  {
    id: "shortcuts-backups",
    title: "7. Keyboard Shortcuts, Themes & Backups",
    category: "Customization",
    summary:
      "Customize colors, shortcuts, plugins, and run link integrity checks or JSON backups.",
    sections: [
      {
        heading: "Essential Shortcuts (Customizable in Settings)",
        body: "Ctrl+P: Command Palette · Ctrl+O: Quick Switcher · Ctrl+N: New Note · Ctrl+D: Today's Daily Note · Ctrl+Shift+C: Calendar · Ctrl+G: Knowledge Graph · Ctrl+E: Switch Editor Mode · Ctrl+S: Force Save.",
      },
      {
        heading: "Backups & Integrity Checks",
        body: "Open Settings -> Data & Integrity to export a full JSON backup of all notes, canvases, bookmarks, and settings, or scan your vault for unresolved links and orphan notes.",
      },
    ],
  },
];

export const HelpCenter: React.FC = () => {
  const { createNote, openSpecialTab, setToast } = useNexusStore();
  const [selectedId, setSelectedId] = useState(HELP_ARTICLES[0].id);
  const [filter, setFilter] = useState("");

  const filteredArticles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return HELP_ARTICLES;
    return HELP_ARTICLES.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.sections.some(
          (s) =>
            s.heading.toLowerCase().includes(q) ||
            s.body.toLowerCase().includes(q)
        )
    );
  }, [filter]);

  const activeArticle =
    filteredArticles.find((a) => a.id === selectedId) ??
    filteredArticles[0] ??
    HELP_ARTICLES[0];

  const handleCopySnippet = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setToast("Snippet copied to clipboard");
  };

  const handleCreateSandboxNote = async (article: HelpArticle) => {
    const snippet = article.sections
      .map((s) => `## ${s.heading}\n\n${s.body}\n\n${s.exampleMarkdown ?? ""}`)
      .join("\n");
    await createNote(
      `Help Reference - ${article.category}.md`,
      `# ${article.title}\n\n${snippet}`
    );
  };

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-primary)]">
      {/* Article List Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--border-color)] bg-[var(--bg-secondary)]">
        <div className="border-b border-[var(--border-color)] p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <HelpCircle className="h-4 w-4 text-[var(--accent)]" />
            <span>Help Articles & Guides</span>
          </div>
          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search help topics..."
              className="w-full rounded-md bg-[var(--bg-primary)] py-1.5 pl-8 pr-2 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredArticles.map((art) => {
            const active = activeArticle.id === art.id;
            return (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelectedId(art.id)}
                className={`w-full rounded-lg px-3 py-2 text-left transition ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]/50"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
                }`}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  {art.category}
                </div>
                <div className="mt-0.5 text-xs font-medium">{art.title}</div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Article Reader */}
      <div className="flex-1 overflow-y-auto p-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-color)] pb-5">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                <BookOpen className="h-3 w-3" /> {activeArticle.category}
              </span>
              <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                {activeArticle.title}
              </h1>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {activeArticle.summary}
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleCreateSandboxNote(activeArticle)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
            >
              <FilePlus className="h-3.5 w-3.5 text-[var(--accent)]" /> Save Copy to Vault
            </button>
          </div>

          <div className="space-y-5">
            {activeArticle.sections.map((sec, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5"
              >
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {sec.heading}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {sec.body}
                </p>
                {sec.exampleMarkdown && (
                  <div className="mt-3 overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]">
                    <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3 py-1.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                      <span>Markdown Example</span>
                      <button
                        type="button"
                        onClick={() => handleCopySnippet(sec.exampleMarkdown!)}
                        className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                    <pre className="overflow-x-auto p-3 font-mono text-xs text-[#EDF2EF]">
                      {sec.exampleMarkdown}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Quick Jump Footer */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
            <span className="text-xs font-medium text-[var(--text-muted)] mr-2">
              Jump directly to:
            </span>
            <button
              type="button"
              onClick={() => openSpecialTab("home", "Start Here")}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs hover:text-[var(--accent)]"
            >
              <Sparkles className="h-3 w-3" /> Home Hub
            </button>
            <button
              type="button"
              onClick={() => openSpecialTab("calendar", "Calendar")}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs hover:text-[#E04F5F]"
            >
              <Calendar className="h-3 w-3" /> Calendar
            </button>
            <button
              type="button"
              onClick={() => openSpecialTab("graph", "Knowledge Graph")}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs hover:text-[var(--accent)]"
            >
              <GitFork className="h-3 w-3" /> Knowledge Graph
            </button>
            <button
              type="button"
              onClick={() => openSpecialTab("settings", "Settings")}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-primary)] px-2.5 py-1 text-xs hover:text-[var(--accent)]"
            >
              <Keyboard className="h-3 w-3" /> Shortcuts & Themes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
