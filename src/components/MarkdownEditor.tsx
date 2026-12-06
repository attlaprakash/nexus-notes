import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  keymap,
  lineNumbers as cmLineNumbers,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags as lezerTags } from "@lezer/highlight";
import {
  autocompletion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { searchKeymap } from "@codemirror/search";
import {
  Bold,
  BookOpen,
  CheckSquare,
  Code,
  Download,
  Edit3,
  Eye,
  FileCode2,
  Heading,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  Quote,
  Star,
  Strikethrough,
  Table,
  FileSpreadsheet,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { FileEntry } from "../types/nexus";

function flattenNoteNames(entries: FileEntry[]): Array<{ name: string; path: string }> {
  const out: Array<{ name: string; path: string }> = [];
  for (const e of entries) {
    if (e.isDir) out.push(...flattenNoteNames(e.children));
    else if (e.extension === "md") {
      out.push({ name: e.name.replace(/\.md$/i, ""), path: e.path });
    }
  }
  return out;
}

const markdownHighlightStyle = HighlightStyle.define([
  { tag: lezerTags.heading1, fontSize: "1.65em", fontWeight: "700" },
  { tag: lezerTags.heading2, fontSize: "1.4em", fontWeight: "700" },
  { tag: lezerTags.heading3, fontSize: "1.2em", fontWeight: "600" },
  { tag: lezerTags.strong, fontWeight: "700" },
  { tag: lezerTags.emphasis, fontStyle: "italic" },
  { tag: lezerTags.strikethrough, textDecoration: "line-through" },
  { tag: lezerTags.monospace, fontFamily: "var(--nexus-mono)", color: "#a5b4fc" },
  { tag: lezerTags.link, color: "#818cf8", textDecoration: "underline" },
  { tag: lezerTags.quote, color: "#94a3b8", fontStyle: "italic" },
  { tag: lezerTags.meta, color: "#64748b" },
]);

function createLivePreviewPlugin() {
  return ViewPlugin.fromClass(
    class {
      decorations = Decoration.none;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = this.build(update.view);
        }
      }
      build(view: EditorView) {
        const builder = new RangeSetBuilder<Decoration>();
        const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];

        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            const text = line.text;

            // Highlight ==text==
            const hlRe = /==([^=\n]+)==/g;
            let m: RegExpExecArray | null;
            while ((m = hlRe.exec(text)) !== null) {
              ranges.push({
                from: line.from + m.index,
                to: line.from + m.index + m[0].length,
                deco: Decoration.mark({ class: "cm-nexus-highlight" }),
              });
            }

            // Wikilinks [[...]]
            const wlRe = /!?\[\[([^\]\n]+)\]\]/g;
            while ((m = wlRe.exec(text)) !== null) {
              ranges.push({
                from: line.from + m.index,
                to: line.from + m.index + m[0].length,
                deco: Decoration.mark({ class: "cm-nexus-wikilink" }),
              });
            }

            // Tags #tag
            const tagRe = /(?:^|[\s,(])(#[A-Za-z][A-Za-z0-9_/-]*)/g;
            while ((m = tagRe.exec(text)) !== null) {
              const offset = m[0].indexOf("#");
              const start = line.from + m.index + offset;
              ranges.push({
                from: start,
                to: start + m[1].length,
                deco: Decoration.mark({ class: "cm-nexus-tag" }),
              });
            }

            if (line.to >= to) break;
            pos = line.to + 1;
          }
        }

        ranges.sort((a, b) => a.from - b.from || a.to - b.to);
        for (const r of ranges) {
          if (r.from < r.to) {
            builder.add(r.from, r.to, r.deco);
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

interface MarkdownEditorProps {
  path: string;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({ path }) => {
  const {
    notesByPath,
    draftContentByPath,
    updateDraftContent,
    saveNoteNow,
    savingPaths,
    settings,
    setEditorMode,
    fileTree,
    tags,
    bookmarks,
    addBookmark,
    removeBookmark,
    openNote,
    createNote,
    toggleTaskCheckbox,
    jumpRequest,
    setToast,
  } = useNexusStore();

  const note = notesByPath[path];
  const content = draftContentByPath[path] ?? note?.content ?? "";
  const isSaving = Boolean(savingPaths[path]);

  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const readingRef = useRef<HTMLDivElement>(null);
  const [templates, setTemplates] = useState<string[]>([]);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [embedContents, setEmbedContents] = useState<Record<string, string>>({});

  const allNotes = useMemo(() => flattenNoteNames(fileTree), [fileTree]);
  const isBookmarked = useMemo(
    () => bookmarks.find((b) => b.target === path),
    [bookmarks, path]
  );

  useEffect(() => {
    nexusApi
      .listTemplates(settings.templatesFolder)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [settings.templatesFolder, fileTree]);

  // Resolve embeds in reading mode (both markdown notes and image attachments)
  useEffect(() => {
    if (settings.editorMode !== "reading" || !note) return;
    const embeds = note.outgoingLinks.filter((l) => l.isEmbed);
    if (embeds.length === 0) return;

    embeds.forEach(async (emb) => {
      const target = emb.targetNote;
      if (!target) return;
      if (emb.resolvedPath) {
        try {
          const doc = await nexusApi.readNote(emb.resolvedPath);
          setEmbedContents((prev) => ({
            ...prev,
            [target]: `md::${doc.htmlPreview}`,
          }));
        } catch {
          // ignore
        }
      } else if (/\.(png|jpe?g|gif|webp|svg)$/i.test(target)) {
        try {
          const candidate = target.includes("/")
            ? target
            : `${settings.attachmentsFolder}/${target}`;
          const dataUrl = await nexusApi.readAttachmentDataUrl(candidate);
          setEmbedContents((prev) => ({ ...prev, [target]: `img::${dataUrl}` }));
        } catch {
          // try root path
          try {
            const dataUrl = await nexusApi.readAttachmentDataUrl(target);
            setEmbedContents((prev) => ({
              ...prev,
              [target]: `img::${dataUrl}`,
            }));
          } catch {
            // missing attachment
          }
        }
      }
    });
  }, [settings.editorMode, note, settings.attachmentsFolder]);

  // Mount / rebuild CodeMirror 6 when mode/theme/settings/path change
  useEffect(() => {
    if (settings.editorMode === "reading" || !editorHostRef.current) return;

    const noteChoicesRef = allNotes;
    const tagChoicesRef = tags;

    const completionSource = (ctx: CompletionContext) => {
      const before = ctx.matchBefore(/(\[\[[^\]\n]*|#[A-Za-z0-9_/-]*)/);
      if (!before) return null;
      if (before.text.startsWith("[[")) {
        const query = before.text.slice(2).toLowerCase();
        return {
          from: before.from + 2,
          options: noteChoicesRef
            .filter((n) => n.name.toLowerCase().includes(query))
            .slice(0, 30)
            .map((n) => ({
              label: n.name,
              detail: n.path,
              apply: `${n.name}]]`,
            })),
        };
      }
      if (before.text.startsWith("#")) {
        const query = before.text.slice(1).toLowerCase();
        return {
          from: before.from + 1,
          options: tagChoicesRef
            .filter((t) => t.tag.toLowerCase().includes(query))
            .slice(0, 25)
            .map((t) => ({
              label: t.tag,
              detail: `${t.count} note(s)`,
            })),
        };
      }
      return null;
    };

    const wrapSelection = (before: string, after = before) => {
      return (view: EditorView) => {
        const { from, to } = view.state.selection.main;
        const selected = view.state.sliceDoc(from, to);
        view.dispatch({
          changes: { from, to, insert: `${before}${selected}${after}` },
          selection: {
            anchor: from + before.length,
            head: from + before.length + selected.length,
          },
        });
        return true;
      };
    };

    const extensions = [
      history(),
      EditorView.lineWrapping,
      EditorState.tabSize.of(settings.tabSize),
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      syntaxHighlighting(markdownHighlightStyle),
      autocompletion({ override: [completionSource] }),
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        indentWithTab,
        { key: "Mod-b", run: wrapSelection("**") },
        { key: "Mod-i", run: wrapSelection("*") },
        { key: "Mod-k", run: wrapSelection("[[", "]]") },
        {
          key: "Mod-s",
          run: () => {
            saveNoteNow(path);
            return true;
          },
        },
      ]),
      EditorView.contentAttributes.of({
        spellcheck: settings.spellcheck ? "true" : "false",
      }),
      EditorView.theme(
        {
          "&": {
            height: "100%",
            fontSize: `${settings.fontSize}px`,
            fontFamily: settings.fontFamily,
            backgroundColor: "transparent",
            color: "var(--text-primary)",
          },
          ".cm-scroller": {
            overflow: "auto",
            fontFamily: "inherit",
            lineHeight: "1.7",
          },
          ".cm-content": {
            maxWidth: `${settings.lineWidth}px`,
            margin: "0 auto",
            padding: "24px 28px 120px 28px",
          },
          ".cm-gutters": {
            backgroundColor: "transparent",
            border: "none",
            color: "var(--text-muted)",
          },
          ".cm-cursor": {
            borderLeftColor: "var(--accent)",
          },
          ".cm-activeLine": {
            backgroundColor: "rgba(128, 128, 160, 0.06)",
          },
          ".cm-nexus-highlight": {
            backgroundColor: "rgba(250, 204, 21, 0.25)",
            borderRadius: "3px",
            padding: "0 2px",
          },
          ".cm-nexus-wikilink": {
            color: "var(--accent)",
            backgroundColor: "rgba(99, 102, 241, 0.12)",
            borderRadius: "4px",
            padding: "1px 3px",
            cursor: "pointer",
          },
          ".cm-nexus-tag": {
            color: "#38bdf8",
            backgroundColor: "rgba(56, 189, 248, 0.12)",
            borderRadius: "999px",
            padding: "1px 6px",
            fontSize: "0.9em",
          },
        },
        { dark: settings.theme === "dark" }
      ),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          updateDraftContent(path, update.state.doc.toString());
        }
      }),
      EditorView.domEventHandlers({
        click: (event, view) => {
          if (!(event.ctrlKey || event.metaKey)) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos == null) return false;
          const line = view.state.doc.lineAt(pos);
          const col = pos - line.from;
          const re = /!?\[\[([^\]\n]+)\]\]/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(line.text)) !== null) {
            if (col >= m.index && col <= m.index + m[0].length) {
              const target = m[1].split("|")[0].split("#")[0].trim();
              if (target) {
                const found = allNotes.find(
                  (n) =>
                    n.name.toLowerCase() === target.toLowerCase() ||
                    n.path.toLowerCase() === `${target.toLowerCase()}.md`
                );
                if (found) openNote(found.path);
                else createNote(`${target}.md`);
                return true;
              }
            }
          }
          return false;
        },
      }),
    ];

    if (settings.lineNumbers) {
      extensions.push(cmLineNumbers());
    }
    if (settings.editorMode === "live") {
      extensions.push(createLivePreviewPlugin());
    }

    const state = EditorState.create({
      doc: content,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: editorHostRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [
    path,
    settings.editorMode,
    settings.theme,
    settings.fontSize,
    settings.fontFamily,
    settings.lineWidth,
    settings.lineNumbers,
    settings.tabSize,
    settings.spellcheck,
  ]);

  // Sync external content updates (e.g., task toggle, frontmatter update) into CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== content) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: content },
      });
    }
  }, [content]);

  // Handle jump-to-line requests from Outline / Backlinks
  useEffect(() => {
    if (!jumpRequest || jumpRequest.path !== path) return;
    const view = viewRef.current;
    if (!view) return;
    const lineNum = Math.min(
      Math.max(1, jumpRequest.line),
      view.state.doc.lines
    );
    const line = view.state.doc.line(lineNum);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    view.focus();
  }, [jumpRequest, path]);

  const applySnippet = (before: string, after = "", placeholder = "") => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to) || placeholder;
    view.dispatch({
      changes: { from, to, insert: `${before}${selected}${after}` },
      selection: {
        anchor: from + before.length,
        head: from + before.length + selected.length,
      },
    });
    view.focus();
  };

  const handleUploadAttachment = async (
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
        const embedName = savedRel.split("/").pop() ?? savedRel;
        applySnippet(`![[${embedName}]]`);
        setToast(`Attached ${embedName}`);
      } catch (err) {
        setToast(`Attachment upload failed: ${String(err)}`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleInsertTemplate = async (tplPath: string) => {
    setTemplateMenuOpen(false);
    try {
      const rendered = await nexusApi.renderTemplate(
        tplPath,
        note?.title ?? path
      );
      applySnippet(rendered);
    } catch (e) {
      setToast(`Template error: ${String(e)}`);
    }
  };

  const handleExportMarkdown = () => {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = path.split("/").pop() ?? "note.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Enhance Reading mode DOM interactions (wikilinks, task checkboxes, embeds)
  const handleReadingClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const linkEl = target.closest(".nexus-wikilink") as HTMLElement | null;
    if (linkEl) {
      e.preventDefault();
      const targetNote = linkEl.dataset.target ?? "";
      if (!targetNote) return;
      const found = allNotes.find(
        (n) =>
          n.name.toLowerCase() === targetNote.toLowerCase() ||
          n.path.toLowerCase() === `${targetNote.toLowerCase()}.md`
      );
      if (found) openNote(found.path);
      else createNote(`${targetNote}.md`);
      return;
    }

    if (
      target instanceof HTMLInputElement &&
      target.type === "checkbox" &&
      readingRef.current
    ) {
      const allBoxes = Array.from(
        readingRef.current.querySelectorAll<HTMLInputElement>(
          'input[type="checkbox"]'
        )
      );
      const idx = allBoxes.indexOf(target);
      if (idx !== -1) {
        e.preventDefault();
        toggleTaskCheckbox(path, idx);
      }
    }
  };

  // Populate embeds inside Reading mode after HTML renders
  useEffect(() => {
    if (settings.editorMode !== "reading" || !readingRef.current) return;
    const embedEls = readingRef.current.querySelectorAll<HTMLElement>(".nexus-embed");
    embedEls.forEach((el) => {
      const t = el.dataset.target ?? "";
      const resolved = embedContents[t];
      if (!resolved) return;
      if (resolved.startsWith("img::")) {
        const src = resolved.slice(5);
        el.innerHTML = `<img src="${src}" alt="${t}" class="max-w-full rounded-lg border border-[var(--border-color)] my-2" />`;
      } else if (resolved.startsWith("md::")) {
        const html = resolved.slice(4);
        el.innerHTML = `<div class="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 my-2"><div class="text-xs font-semibold text-[var(--accent)] mb-1">Embedded: ${t}</div><div class="text-sm">${html}</div></div>`;
      }
    });
  }, [settings.editorMode, note?.htmlPreview, embedContents]);

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      {/* Editor Header / Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5">
        {/* Formatting buttons */}
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            title="Heading"
            onClick={() => applySnippet("## ", "", "Heading")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Heading className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Bold (Ctrl+B)"
            onClick={() => applySnippet("**", "**", "bold")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Italic (Ctrl+I)"
            onClick={() => applySnippet("*", "*", "italic")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Strikethrough"
            onClick={() => applySnippet("~~", "~~", "text")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Highlight"
            onClick={() => applySnippet("==", "==", "highlight")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Highlighter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Checklist"
            onClick={() => applySnippet("- [ ] ", "", "Task")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <CheckSquare className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Blockquote"
            onClick={() => applySnippet("> ", "", "Quote")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Code Block"
            onClick={() => applySnippet("```\n", "\n```", "code")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Code className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Insert Table"
            onClick={() =>
              applySnippet(
                "\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n"
              )
            }
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Table className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Insert Wikilink (Ctrl+K)"
            onClick={() => applySnippet("[[", "]]", "Note")}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <label
            title="Attach Image / File"
            className="cursor-pointer rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <input type="file" onChange={handleUploadAttachment} className="hidden" />
          </label>

          <div className="relative">
            <button
              type="button"
              title="Insert Template"
              onClick={() => setTemplateMenuOpen((v) => !v)}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
            </button>
            {templateMenuOpen && (
              <div className="absolute left-0 top-8 z-30 w-56 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-1.5 shadow-xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                  Templates ({settings.templatesFolder}/)
                </div>
                {templates.length === 0 ? (
                  <div className="px-2 py-2 text-xs text-[var(--text-muted)]">
                    No templates found in {settings.templatesFolder}/.
                  </div>
                ) : (
                  templates.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => handleInsertTemplate(tpl)}
                      className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
                    >
                      {tpl.split("/").pop()?.replace(/\.md$/i, "")}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mode Switcher & Actions */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">
            {isSaving ? "Saving..." : "Saved"}
          </span>

          <div className="flex rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setEditorMode("source")}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition ${
                settings.editorMode === "source"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <FileCode2 className="h-3 w-3" /> Source
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("live")}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition ${
                settings.editorMode === "live"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Edit3 className="h-3 w-3" /> Live
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("reading")}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition ${
                settings.editorMode === "reading"
                  ? "bg-[var(--accent)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <BookOpen className="h-3 w-3" /> Reading
            </button>
          </div>

          <button
            type="button"
            title={isBookmarked ? "Remove Bookmark" : "Bookmark Note"}
            onClick={() => {
              if (isBookmarked) removeBookmark(isBookmarked.id);
              else addBookmark("note", path, note?.title ?? path);
            }}
            className={`rounded p-1.5 transition ${
              isBookmarked
                ? "text-amber-400"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isBookmarked ? "fill-amber-400" : ""}`} />
          </button>

          <button
            type="button"
            title="Export Markdown"
            onClick={handleExportMarkdown}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Editor or Reading Surface */}
      {settings.editorMode === "reading" ? (
        <div className="flex-1 overflow-y-auto px-7 py-6">
          <div
            style={{
              maxWidth: `${settings.lineWidth}px`,
              fontSize: `${settings.fontSize}px`,
              fontFamily: settings.fontFamily,
            }}
            className="mx-auto"
          >
            {/* Frontmatter Properties Banner */}
            {note && Object.keys(note.frontmatter ?? {}).length > 0 && (
              <div className="mb-5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Eye className="h-3 w-3" /> Properties
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(note.frontmatter).map(([k, v]) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text-muted)]">
                        {k}:
                      </span>
                      <span className="truncate text-[var(--text-primary)]">
                        {Array.isArray(v) ? v.join(", ") : String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div
              ref={readingRef}
              onClick={handleReadingClick}
              className="nexus-reading"
              dangerouslySetInnerHTML={{ __html: note?.htmlPreview ?? "" }}
            />
          </div>
        </div>
      ) : (
        <div ref={editorHostRef} className="flex-1 overflow-hidden" />
      )}
    </div>
  );
};
