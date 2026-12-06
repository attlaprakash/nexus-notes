# Nexus Notes

A local-first, Rust-powered Obsidian-inspired knowledge management desktop application built with **Tauri 2**, **Rust**, **SQLite (SQLx)**, **Tantivy**, **React**, **TypeScript**, **CodeMirror 6**, **D3.js**, and **React Flow**.

## Features

- **Markdown Workspace:** Source, Live-Preview, and Reading modes with CodeMirror 6, YAML frontmatter properties, interactive task checklists, `==highlights==`, code blocks, tables, and attachments.
- **Linking Engine:** Supports `[[Note]]`, `[[Note|Alias]]`, `[[Note#Heading]]`, `[[Note#^block-id]]`, `![[Embed]]`, `#tags`, backlinks, unlinked mentions, and automatic link rewriting on rename/move.
- **Knowledge Graph:** Interactive D3.js global & local graphs with zoom/pan, node dragging, search/tag/folder filters, depth control, orphan hiding, and unresolved ghost nodes.
- **Full-Text Search:** Tantivy search engine with fuzzy matching, exact phrase search, tag/folder filters, and highlighted snippets.
- **Infinite Canvas:** Visual node-and-edge boards saved as `.canvas` JSON files (text cards, linked note cards, image cards, web link cards).
- **Productivity & Customization:** Daily notes, templates, bookmarks, command palette (`Ctrl+P`), quick switcher (`Ctrl+O`), split panes, dark/light themes, custom accent colors, custom shortcuts, plugin architecture, link integrity checks, and JSON backup/restore.

## Running From Source

```powershell
npm.cmd install
npm.cmd run tauri dev
```

## Building a Release Package

```powershell
npm.cmd run tauri build
```

## Updating the App on GitHub

1. Bump the version in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
2. Commit and push your code changes:
   ```powershell
   git add .
   git commit -m "Release v0.1.1"
   git push origin main
   ```
3. Tag the release and push the tag (triggers GitHub Actions to build and attach the Windows `.exe` automatically), **or** upload `Nexus-Notes-Standalone.exe` manually to a new GitHub Release via `gh release create`:
   ```powershell
   git tag v0.1.1
   git push origin v0.1.1
   ```
