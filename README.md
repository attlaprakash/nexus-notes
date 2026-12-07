# Nexus Notes

**Nexus Notes** is a fast, local-first desktop and Android knowledge management application combining **Obsidian-style networked Markdown notes**, **Notion-inspired databases, slash commands, and page customization**, **finance & daily task tracking**, and a **full interactive calendar**—powered by a **Rust + Tauri 2** backend and a **React + TypeScript + CodeMirror 6** frontend.

Everything is stored **100% locally on your device** as plain, portable `.md` and `.canvas` files—no cloud lock-in, no subscriptions, and instant offline performance.

---

## Table of Contents

1. [Visual Design & Themes](#visual-design--themes)
2. [Core Capabilities](#core-capabilities)
3. [Performance, Low-Resource & Data Safety](#performance-low-resource--data-safety)
4. [Where Your Data Is Stored](#where-your-data-is-stored)
5. [Quick Start (Windows Installer, Portable & Android APK)](#quick-start-windows-installer-portable--android-apk)
6. [Default Keyboard Shortcuts](#default-keyboard-shortcuts)
7. [Architecture & Project Structure](#architecture--project-structure)
8. [Building & Testing From Source](#building--testing-from-source)
9. [Updating & Publishing Releases on GitHub](#updating--publishing-releases-on-github)

---

## Visual Design & Themes

Nexus Notes uses a distraction-free **Charcoal Black** workspace accented with **Forest Green** for active navigation and links, and **Crimson Red** for calendar deadlines, unpaid payment alerts, unresolved links, and destructive actions:

- **Charcoal Forest (Default Dark):** Deep charcoal surfaces (`#121414` / `#181B1B`), Forest Green (`#2E7D5B`), and Crimson Red (`#C93B4B`).
- **Deep Moss:** Rich dark pine-charcoal theme with bright emerald accents.
- **Crimson Noir:** Warm charcoal with bold Crimson Red as the primary accent.
- **Warm Paper (Light Mode):** High-contrast daylight palette (`#FAFBF9` / `#F2F4F1`) preserving Forest Green and Crimson Red readability.
- Plus custom accent color pickers, font size sliders, readable line width controls, and custom CSS snippet support in **Settings → Appearance**.

---

## Core Capabilities

### 1. Beginner-Friendly Home Hub & Built-In Help Center
- **Home Hub (*Start Here*):** Automatically welcomes new users with vault statistics, 1-click quick actions (*Today's Daily Note*, *Calendar*, *Vault Database*, *Knowledge Graph*), recent notes, customizable starter templates, and an interactive **5-Step Getting Started Checklist** whose progress persists across sessions.
- **Help Center (`?`):** Includes **7 built-in, searchable help articles** covering workspace basics, `/` slash commands, `[[wikilinks]]`, Notion-style folder databases, finance calculations, calendar date types, knowledge graph, and backups—complete with copyable Markdown examples.

### 2. Markdown Editor & Notion-Style Page Customization
- **Three Editor Modes (`Ctrl+E`):**
  - **Source Mode:** Raw Markdown editing with CodeMirror 6 syntax highlighting, undo/redo, and line numbers.
  - **Live-Preview Mode:** Styled headings, highlights, `[[wikilink]]` pills, `#tag` badges, and `Ctrl+Click` link navigation while editing.
  - **Reading Mode:** Rendered HTML powered by Rust (`pulldown-cmark`) with clickable task checkboxes (persisted back to disk), resolved note/image embeds, and styled callouts.
- **`/` Slash Command Menu:** Type `/` anywhere in the editor to insert Headings (`H1`–`H3`), Checklists, Info/Tip/Warning/Danger Callouts (`> [!info]`), Collapsible Toggles (`<details>`), Colored Text, Highlights (`==text==`), Tables, Code Blocks, Dividers, Wikilinks, and Today's Date.
- **Custom Text Colors:** Apply Forest Green, Crimson Red, Warm Amber, Sky Blue, Soft Mint, Gray, or any custom hex color directly from the editor toolbar or `/` menu.
- **Page Icons, Cover Banners & Layout Controls:** Add an emoji icon and gradient cover banner (*Forest Mist*, *Crimson Horizon*, *Charcoal Grid*, *Amber Dusk*) to any note, switch between **Readable** and **Full Width**, choose **Sans / Serif / Mono** typography per page, or **Lock** a page as read-only (stored cleanly in YAML frontmatter).

### 3. Bidirectional Linking Engine & File Explorer
- Supports `[[Note]]`, `[[Note|Alias]]`, `[[Note#Heading]]`, `[[Note#^block-id]]`, `![[Embed]]`, `#tags` (inline and YAML frontmatter), and `^block-id` references.
- **Right Context Sidebar:** Live **Backlinks**, **Outgoing Links** (click unresolved links to create the note), **Unlinked Mentions** (one-click *Link* button converts plain text into `[[Note]]`), **Document Outline**, **YAML Properties Editor**, and **Local Graph**.
- **Automatic Rename Synchronization:** Renaming or moving a note/folder in the File Explorer automatically rewrites `[[...]]` and `![[...]]` links across all notes in the vault atomically.
- **File Explorer:** Nested folders, drag-and-drop moving, right-click context menus, sorting (`A–Z`, `Z–A`, `Newest`, `Oldest`), live filtering, duplicate note, bookmarks, and `.md` file import/export.

### 4. Notion-Style Folder Databases, Finance & Task Calculations
Open the whole vault or right-click any folder (**Open as Database / Board**) to work with your Markdown notes as structured records driven by YAML frontmatter:
- **Three Views:**
  - **Table View:** Inline editing for `status`, `date`, `dateType`, `category`, `budget`, `amount`, attachments, and per-row **custom text colors**.
  - **Kanban Board View:** Drag-and-drop cards across columns (`Backlog`, `To Do`, `In Progress`, `Done`) or create new cards inside any column.
  - **Gallery View:** Visual card grid displaying attached image thumbnails, cover banners, excerpts, finance badges, and task progress.
- **Live Finance & Daily Task Calculator:**
  - Automatically aggregates **Total Budget**, **Total Spent**, **Total Income**, and **Budget Remaining** across all notes in the view.
  - Computes **Daily Task Completion (`done / total` & `%`)** and lets you expand and check off `- [ ]` tasks directly from the table.
- **Customizable Starter Templates:** Choose from *Daily Task & Focus Planner*, *Finance & Expense Entry*, *Birthday & Gift Planner*, *Meeting & Action Items*, and *Project & Sprint Spec*—edit them before creating, and optionally save customized templates to your `Templates/` folder.

### 5. Interactive Calendar with Date Types
Open the **Calendar** (`Ctrl+Shift+C`) for a combined Notion Calendar + Obsidian Daily Notes planner:
- **Month, Week, and Agenda & Payments Views.**
- **Date Types (`dateType`):**
  - `🎂 Birthday` (recurs annually by month & day)
  - `💳 Payment Due` (highlighted in Crimson Red with amount tracking, overdue highlight, and Paid/Unpaid toggle + total unpaid bills summary)
  - `⏰ Deadline`
  - `📅 Meeting` (with optional event time)
  - `🔔 Reminder`
  - `📓 Daily Note`
  - `📝 Note`
- **Interactive Scheduling:** Click any day to add a new event/payment/birthday or open that date's Daily Note, check off tasks inline, or drag-and-drop items across days to reschedule them in YAML frontmatter.

### 6. Knowledge Graph, Infinite Canvas & Tantivy Full-Text Search
- **Knowledge Graph (D3.js):** Global & Local interactive force-directed graph with zoom/pan, node dragging, hover neighbor highlighting, tag/folder/text filters, configurable local depth (`1–4`), orphan hiding, and unresolved ghost nodes.
- **Infinite Canvas (React Flow):** Create `.canvas` boards with editable Text Cards, linked Note Cards, Image Cards, and Web Link Cards, resize/connect nodes, and persist layouts automatically as `.canvas` JSON files.
- **Full-Text Search (Tantivy):** Instant search across titles, body text, and tags with **Fuzzy**, **Exact Phrase**, **Tag**, and **Folder** filters, highlighted snippets, and keyboard navigation.

### 7. Productivity, Plugins & Data Safety
- **Multiple Tabs & Split Panes**, **Command Palette (`Ctrl+P`)**, **Quick Switcher (`Ctrl+O`)**, **Bookmarks**, **Daily Notes (`Ctrl+D`)**, and **Customizable Keyboard Shortcuts**.
- **Built-In Plugin Architecture:** Enable/disable modular plugins in **Settings → Plugins**:
  - *Reading Time & Flow Stats*
  - *Focus Sprint Timer (25-min Pomodoro in Status Bar)*
  - *Zen Focus Mode*
  - *High-Contrast Prose*
- **Link Integrity & JSON Backups:** Scan your vault for unresolved links, orphan notes, duplicate titles, or malformed frontmatter, and export/restore complete `.json` vault backups in **Settings → Data & Integrity**.

---

## Performance, Low-Resource & Data Safety

- **Performance Mode (`Auto` / `Balanced` / `Low-Resource 4GB`):** Configure in **Settings → Appearance**. Tunes Tantivy heap budgets (`15 MB` vs `24 MB`), SQLite cache size & connection pooling, indexing batch sizes, attachment caps (`5 MB` vs `25 MB`), LRU editor cache (`15` vs `40` notes), and high-scale HTML5 `<canvas>` rendering in the Knowledge Graph (`>350` nodes or low-resource mode).
- **Large Vault Responsiveness:** Incremental startup syncing (`file_mtime_ns`, `file_size`, `content_hash`), multi-row batched SQLite upserts, virtualized File Explorer tree (`>120` visible rows), and lazy-loaded workspace tabs (`React.lazy`).
- **External Conflict Protection:** Saves compare SHA-256 `contentHash` (`save_note_checked`) so external disk edits trigger a non-destructive **Reload / Keep Mine** banner instead of silent overwrites.
- **Snapshot Version History & Auto-Recovery:** Automatic `note_versions` snapshots on save/conflict/restore, 1-click **Write Auto-Backup** (`.nexus/auto-backup.json`), and automatic `PRAGMA quick_check` SQLite corruption quarantine + full rebuild from Markdown files.
- **Security Hardening:** Strict Tauri CSP, symlink escape checks, dangerous executable attachment blocking (`.exe`, `.ps1`, `.bat`, `.sh`, etc.), SVG/script/CSS injection filtering, and `http://`/`https://` canvas link validation.

---

## Where Your Data Is Stored

- **Default Vault Folder:**
  - **Windows:** `Documents\NexusNotesVault` (for example, `C:\Users\<YourName>\Documents\NexusNotesVault` or `OneDrive\Documents\NexusNotesVault`).
  - **Android:** App-private local storage (`NexusNotesVault` inside Android `files` directory so it works reliably under Android Scoped Storage).
  - Desktop users can switch to any folder via the top bar or **Settings → Data & Integrity → Switch Vault**.
- **Plain Markdown & Canvas Files:** Stored directly inside your vault folder so your notes remain readable in any editor.
- **Local Indexes (`<YourVault>\.nexus\`):**
  - `nexus.db` — SQLite WAL metadata, resolved links, backlinks, tags, bookmarks, version snapshots, and workspace settings.
  - `tantivy_index/` — Tantivy full-text search index.
- **Live File Watcher:** External edits to `.md` files in your desktop vault folder are automatically detected via `notify` and reindexed.

---

## Quick Start (Windows Installer, Portable & Android APK)

1. Go to the [**Releases**](https://github.com/attlaprakash/nexus-notes/releases) page on GitHub (or use the packaged files in the workspace):
2. **Windows Installer (Recommended — install/uninstall anywhere):**
   - Download **`Nexus-Notes-0.1.0-x64-Setup.exe`** (`~8.7 MB`).
   - Run the installer—it installs `Nexus Notes.exe` with `WebView2Loader.dll`, checks for WebView2 Runtime, adds Start Menu / Desktop shortcuts, and registers in **Windows Settings → Apps → Installed apps** for clean uninstall.
3. **Windows Portable Zip (No installation required):**
   - Download **`Nexus-Notes-0.1.0-win64-portable.zip`** and extract the **entire folder** (`Nexus Notes.exe` must remain next to `WebView2Loader.dll`).
4. **Android APK:**
   - Download **`Nexus-Notes-0.1.0-android.apk`** onto your Android phone/tablet (`arm64-v8a`), allow installing from your file manager/browser when prompted, and open **Nexus Notes**.
   - On narrow mobile screens, sidebars open as slide-over drawers and auto-collapse when you select a note.

---

## Default Keyboard Shortcuts

*(All shortcuts can be rebound in **Settings → Shortcuts**.)*

| Action | Shortcut |
| :--- | :--- |
| Command Palette | `Ctrl+P` |
| Quick Switcher | `Ctrl+O` |
| Create New Note | `Ctrl+N` |
| Open Today's Daily Note | `Ctrl+D` |
| Open Calendar | `Ctrl+Shift+C` |
| Open Knowledge Graph | `Ctrl+G` |
| Full-Text Search | `Ctrl+Shift+F` |
| Cycle Editor Mode (Live / Source / Reading) | `Ctrl+E` |
| Save Note Immediately | `Ctrl+S` |
| Toggle Left Sidebar | `Ctrl+\` |
| Toggle Right Sidebar | `Ctrl+Shift+\` |

---

## Architecture & Project Structure

Rust handles all filesystem operations, path-traversal protection, atomic writes, Markdown parsing, link resolution, SQLite indexing, Tantivy search, and file watching; React + TypeScript handles the UI, CodeMirror 6 editing, D3 graph, and React Flow canvas.

```text
nexus-notes/
├── .github/workflows/
│   ├── ci.yml                      # Cross-platform CI (Ubuntu, Windows, macOS)
│   ├── stress-nightly.yml          # Nightly 10k-note / 50k-link stress suite
│   └── release.yml                 # Automated Windows & Android release builds on v* tags
├── package.json                    # Frontend dependencies & Tauri scripts
├── src/
│   ├── App.tsx                     # Root workspace, themes, shortcuts & watcher listener
│   ├── components/
│   │   ├── HomeHub.tsx             # Beginner start screen & onboarding checklist
│   │   ├── HelpCenter.tsx          # 7 searchable built-in help articles
│   │   ├── MarkdownEditor.tsx      # CodeMirror 6, slash menu, colors, covers, conflict & history UI
│   │   ├── DatabaseView.tsx        # Folder Table / Kanban / Gallery + Finance & Task totals
│   │   ├── CalendarView.tsx        # Month / Week / Agenda calendar with date types
│   │   ├── GraphView.tsx           # D3.js SVG + high-scale HTML5 Canvas interactive graph
│   │   ├── CanvasWorkspace.tsx     # React Flow infinite canvas (.canvas)
│   │   ├── FileExplorer.tsx        # Virtualized tree, drag-and-drop, context menus
│   │   ├── SearchPanel.tsx         # Tantivy full-text, fuzzy, phrase & tag search
│   │   ├── LeftSidebar.tsx         # Responsive activity ribbon & sidebar panels
│   │   ├── RightSidebar.tsx        # Backlinks, unlinked mentions, outline, properties, local graph
│   │   ├── TitleTabsBar.tsx        # Top navigation bar & vault switcher
│   │   ├── WorkspacePane.tsx       # Lazy-loaded multi-tab & split-pane router
│   │   ├── CommandPalette.tsx      # Ctrl+P command launcher
│   │   ├── QuickSwitcher.tsx       # Ctrl+O fast note finder
│   │   ├── SettingsView.tsx        # Themes, Performance Mode, shortcuts, plugins, backups & recovery
│   │   └── StatusBar.tsx           # Vault stats, word count & plugin status items
│   ├── data/templates.ts           # Customizable starter templates
│   ├── plugins/pluginSystem.ts     # Extensible plugin definitions
│   ├── services/tauriClient.ts     # Typed Tauri invoke wrappers
│   ├── store/useNexusStore.ts      # Zustand workspace state, LRU cache, conflict checks & auto-save
│   └── types/nexus.ts              # TypeScript domain models
└── src-tauri/
    ├── Cargo.toml                  # Rust dependencies
    ├── tauri.conf.json             # Tauri 2 window, CSP & bundle configuration
    ├── migrations/
    │   ├── 0001_init.sql           # Core SQLite schema
    │   └── 0002_perf_and_history.sql # Fingerprints, task/excerpt cache & note_versions snapshots
    ├── tests/
    │   └── perf_and_stress.rs      # Conflict, recovery, security & 1k/10k-note stress suite
    ├── gen/android/                # Tauri 2 Android Gradle project (generated via tauri android init)
    └── src/
        ├── lib.rs                  # Tauri app setup, mobile paths & IPC command handlers
        ├── vault.rs                # Vault lifecycle, incremental sync, conflict & version control
        ├── markdown.rs             # pulldown-cmark parser, callouts, sanitizer & link rewriter
        ├── db.rs                   # SQLx SQLite WAL pool, batch indexing & corruption recovery
        ├── search.rs               # Tantivy indexer & candidate phrase lookup
        ├── security.rs             # Path traversal, symlink & attachment guards + atomic writes
        ├── models.rs               # Strongly typed Serde data models
        └── error.rs                # Structured NexusError & Conflict types
```

---

## Building & Testing From Source

### Prerequisites
- **Node.js 20+**
- **Rust (`rustup`)** + C/C++ build toolchain (Visual Studio Build Tools MSVC or WinLibs MinGW-w64 on Windows)
- **WebView2 Runtime** (pre-installed on Windows 10/11)
- *(Optional for Android APK)* **Java JDK 17**, **Android SDK (API 34) + NDK**, and `rustup target add aarch64-linux-android`

### Desktop Commands (Windows PowerShell)

```powershell
# 1. Install frontend packages
npm.cmd install

# 2. Run in development mode (hot-reloading React + Rust backend)
npm.cmd run tauri dev

# 3. Typecheck and build the production frontend
npm.cmd run build

# 4. Run Rust unit, security, reliability & 1k/10k-note stress tests
cd src-tauri
cargo clippy --lib -- -D warnings
cargo test --lib
cargo test --release --test perf_and_stress -- --nocapture
cd ..

# 5. Build Windows NSIS installer (Nexus Notes_0.1.0_x64-setup.exe)
npm.cmd run tauri build -- --bundles nsis
```

### Android APK Commands (Windows PowerShell)

```powershell
$env:JAVA_HOME = "C:\Program Files\Java\jdk-17" # adjust to your JDK 17 path
$env:ANDROID_HOME = "D:\AndroidSdk"
$env:NDK_HOME = "D:\AndroidSdk\ndk\26.3.11579264"

rustup target add aarch64-linux-android
npm.cmd run tauri android init
npm.cmd run tauri android build -- --apk --target aarch64
```

---

## Updating & Publishing Releases on GitHub

1. Update the `"version"` in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
2. Commit and push source changes:
   ```powershell
   git add .
   git commit -m "Release v0.3.0"
   git push origin main
   ```
3. **Automatic Cloud Build:** Push a version tag (`git tag v0.3.0; git push origin v0.3.0`) to trigger `.github/workflows/release.yml`, **or** upload your local Windows Setup `.exe` and Android `.apk` via GitHub CLI:
   ```powershell
   gh release create v0.3.0 .\Nexus-Notes-0.1.0-x64-Setup.exe .\Nexus-Notes-0.1.0-android.apk --title "Nexus Notes v0.3.0" --notes "Release notes"
   ```
