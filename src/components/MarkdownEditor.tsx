import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  keymap,
  lineNumbers as cmLineNumbers,
  placeholder as cmPlaceholder,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as lezerTags } from "@lezer/highlight";
import {
  autocompletion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { searchKeymap } from "@codemirror/search";
import {
  AlertTriangle,
  Bold,
  BookOpen,
  CheckSquare,
  Code,
  Download,
  Edit3,
  Eye,
  FileCode2,
  FileSpreadsheet,
  Heading,
  Highlighter,
  History,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link2,
  Lock,
  MoreHorizontal,
  Palette,
  Pencil,
  Quote,
  Smile,
  Star,
  Strikethrough,
  Table,
  Unlock,
} from "lucide-react";
import {
  STARTER_TEMPLATES,
  renderStarterTemplate,
} from "../data/templates";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { FileEntry, NoteVersionInfo } from "../types/nexus";

const PAGE_ICONS = ["📝", "🌿", "🔥", "💰", "🎂", "📅", "✅", "🚀", "💡", "📚", "📌", "❤️"];

const COVER_PRESETS: Record<string, { label: string; style: string }> = {
  forest: {
    label: "Forest Mist",
    style: "linear-gradient(120deg, #163628 0%, #2E7D5B 55%, #121414 100%)",
  },
  crimson: {
    label: "Crimson Horizon",
    style: "linear-gradient(120deg, #3A1218 0%, #C93B4B 55%, #121414 100%)",
  },
  charcoal: {
    label: "Charcoal Grid",
    style: "linear-gradient(120deg, #181B1B 0%, #2B302F 50%, #121414 100%)",
  },
  amber: {
    label: "Amber Dusk",
    style: "linear-gradient(120deg, #35250F 0%, #D49A3A 55%, #181B1B 100%)",
  },
};

const TEXT_COLOR_SWATCHES = [
  { name: "Forest Green", hex: "#3B9B72" },
  { name: "Crimson Red", hex: "#E04F5F" },
  { name: "Warm Amber", hex: "#D49A3A" },
  { name: "Sky Blue", hex: "#38BDF8" },
  { name: "Soft Mint", hex: "#A7F3D0" },
  { name: "Muted Gray", hex: "#94A3B8" },
];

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
  { tag: lezerTags.monospace, fontFamily: "var(--nexus-mono)", color: "#7CC9A7" },
  { tag: lezerTags.link, color: "#3B9B72", textDecoration: "underline" },
  { tag: lezerTags.quote, color: "#A5B0AA", fontStyle: "italic" },
  { tag: lezerTags.meta, color: "#6D7872" },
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

            const hlRe = /==([^=\n]+)==/g;
            let m: RegExpExecArray | null;
            while ((m = hlRe.exec(text)) !== null) {
              ranges.push({
                from: line.from + m.index,
                to: line.from + m.index + m[0].length,
                deco: Decoration.mark({ class: "cm-nexus-highlight" }),
              });
            }

            const wlRe = /!?\[\[([^\]\n]+)\]\]/g;
            while ((m = wlRe.exec(text)) !== null) {
              ranges.push({
                from: line.from + m.index,
                to: line.from + m.index + m[0].length,
                deco: Decoration.mark({ class: "cm-nexus-wikilink" }),
              });
            }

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
    noteConflicts,
    resolveNoteConflict,
    restoreNoteVersion,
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
    renameOrMove,
    toggleTaskCheckbox,
    updateFrontmatter,
    jumpRequest,
    completeOnboardingStep,
    setToast,
  } = useNexusStore();

  const note = notesByPath[path];
  const content = draftContentByPath[path] ?? note?.content ?? "";
  const isSaving = Boolean(savingPaths[path]);

  const fm = (note?.frontmatter ?? {}) as Record<string, unknown>;
  const pageIcon = typeof fm.icon === "string" ? fm.icon : "";
  const pageCover = typeof fm.cover === "string" ? fm.cover : "";
  const isFullWidth = Boolean(fm.fullWidth);
  const pageFontStyle = typeof fm.fontStyle === "string" ? fm.fontStyle : "sans";
  const isLocked = Boolean(fm.locked);

  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const readingRef = useRef<HTMLDivElement>(null);

  const [templates, setTemplates] = useState<string[]>([]);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [customColorHex, setCustomColorHex] = useState("#3B9B72");
  const [iconMenuOpen, setIconMenuOpen] = useState(false);
  const [coverMenuOpen, setCoverMenuOpen] = useState(false);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<NoteVersionInfo[]>([]);
  const [embedContents, setEmbedContents] = useState<Record<string, string>>({});
  const [renamingFile, setRenamingFile] = useState(false);
  const [renameFileInput, setRenameFileInput] = useState("");
  const conflict = noteConflicts[path] ?? null;

  const startRenameFile = () => {
    const fileName = path.split("/").pop() ?? path;
    setRenameFileInput(fileName.replace(/\.md$/i, ""));
    setRenamingFile(true);
    setPageMenuOpen(false);
  };

  const submitRenameFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameFileInput.trim();
    if (!trimmed) {
      setRenamingFile(false);
      return;
    }
    const parts = path.split("/");
    parts.pop();
    const folderPrefix = parts.length > 0 ? `${parts.join("/")}/` : "";
    const withExt = trimmed.toLowerCase().endsWith(".md") ? trimmed : `${trimmed}.md`;
    const nextPath = trimmed.includes("/") ? withExt : `${folderPrefix}${withExt}`;
    setRenamingFile(false);
    if (nextPath !== path) {
      await renameOrMove(path, nextPath);
    }
  };

  const allNotes = useMemo(() => flattenNoteNames(fileTree), [fileTree]);
  const isBookmarked = useMemo(
    () => bookmarks.find((b) => b.target === path),
    [bookmarks, path]
  );

  const effectiveWidth = isFullWidth ? "100%" : `${settings.lineWidth}px`;
  const effectiveFont =
    pageFontStyle === "serif"
      ? "Georgia, Cambria, 'Times New Roman', serif"
      : pageFontStyle === "mono"
      ? settings.monoFontFamily
      : settings.fontFamily;

  useEffect(() => {
    nexusApi
      .listTemplates(settings.templatesFolder)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [settings.templatesFolder, fileTree]);

  // Resolve embeds in reading mode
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

  // Mount / rebuild CodeMirror 6
  useEffect(() => {
    if (settings.editorMode === "reading" || !editorHostRef.current) return;

    const noteChoicesRef = allNotes;
    const tagChoicesRef = tags;
    const todayIso = new Date().toISOString().slice(0, 10);

    const slashItems = [
      { label: "/h1", detail: "Large Heading", apply: "# " },
      { label: "/h2", detail: "Medium Heading", apply: "## " },
      { label: "/h3", detail: "Small Heading", apply: "### " },
      { label: "/todo", detail: "To-do Checkbox", apply: "- [ ] " },
      { label: "/callout-info", detail: "Forest Info Callout", apply: "> [!info] Note\n> " },
      { label: "/callout-tip", detail: "Forest Tip Callout", apply: "> [!tip] Tip\n> " },
      { label: "/callout-warning", detail: "Amber Warning Callout", apply: "> [!warning] Warning\n> " },
      { label: "/callout-danger", detail: "Crimson Important Callout", apply: "> [!danger] Important\n> " },
      { label: "/toggle", detail: "Collapsible Toggle Block", apply: "<details>\n<summary>Toggle title</summary>\n\nDetails here...\n</details>\n" },
      { label: "/color-green", detail: "Forest Green Text", apply: '<span style="color:#3B9B72">text</span>' },
      { label: "/color-crimson", detail: "Crimson Red Text", apply: '<span style="color:#E04F5F">text</span>' },
      { label: "/highlight", detail: "Highlight Text", apply: "==highlighted==" },
      { label: "/table", detail: "Markdown Table", apply: "| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n" },
      { label: "/code", detail: "Code Block", apply: "```\n\n```" },
      { label: "/quote", detail: "Blockquote", apply: "> " },
      { label: "/divider", detail: "Horizontal Divider", apply: "\n---\n" },
      { label: "/link", detail: "Link to Note [[...]]", apply: "[[" },
      { label: "/date", detail: `Insert Today (${todayIso})`, apply: todayIso },
    ];

    const completionSource = (ctx: CompletionContext) => {
      const slashBefore = ctx.matchBefore(/(?:^|\s)\/[a-zA-Z0-9-]*$/);
      if (slashBefore) {
        const slashOffset = slashBefore.text.indexOf("/");
        const from = slashBefore.from + slashOffset;
        const query = slashBefore.text.slice(slashOffset).toLowerCase();
        return {
          from,
          options: slashItems
            .filter((item) => item.label.includes(query))
            .map((item) => ({
              label: item.label,
              detail: item.detail,
              apply: (view: EditorView, _c: unknown, f: number, t: number) => {
                view.dispatch({ changes: { from: f, to: t, insert: item.apply } });
                completeOnboardingStep("slash-commands");
              },
            })),
        };
      }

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
      EditorState.readOnly.of(isLocked),
      cmPlaceholder("Type '/' for blocks & colors, '[[' to link a note, or start writing..."),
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
            fontFamily: effectiveFont,
            backgroundColor: "transparent",
            color: "var(--text-primary)",
          },
          ".cm-scroller": {
            overflow: "auto",
            fontFamily: "inherit",
            lineHeight: "1.72",
          },
          ".cm-content": {
            maxWidth: effectiveWidth,
            margin: "0 auto",
            padding: "20px 28px 120px 28px",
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
            backgroundColor: "rgba(46, 125, 91, 0.06)",
          },
          ".cm-nexus-highlight": {
            backgroundColor: "rgba(212, 154, 58, 0.25)",
            borderRadius: "3px",
            padding: "0 2px",
          },
          ".cm-nexus-wikilink": {
            color: "var(--accent-hover)",
            backgroundColor: "var(--accent-soft)",
            borderRadius: "4px",
            padding: "1px 4px",
            cursor: "pointer",
          },
          ".cm-nexus-tag": {
            color: "#E04F5F",
            backgroundColor: "rgba(201, 59, 75, 0.14)",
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
    effectiveFont,
    effectiveWidth,
    settings.lineNumbers,
    settings.tabSize,
    settings.spellcheck,
    isLocked,
  ]);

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

  const applySnippet = (before: string, after = "", placeholderText = "") => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to) || placeholderText;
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

  const updateNoteMeta = async (patch: Record<string, unknown>) => {
    const nextFm = { ...fm, ...patch };
    for (const k of Object.keys(nextFm)) {
      if (nextFm[k] === "" || nextFm[k] === null || nextFm[k] === undefined) {
        delete nextFm[k];
      }
    }
    await updateFrontmatter(path, nextFm);
  };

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

  const coverBg =
    COVER_PRESETS[pageCover]?.style ??
    (pageCover.startsWith("linear-gradient") || pageCover.startsWith("#")
      ? pageCover
      : "");

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      {/* Editor Header / Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5">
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

          {/* Custom Text Color Picker */}
          <div className="relative">
            <button
              type="button"
              title="Text Color"
              onClick={() => setColorMenuOpen((v) => !v)}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            >
              <Palette className="h-3.5 w-3.5" />
            </button>
            {colorMenuOpen && (
              <div className="absolute left-0 top-8 z-30 w-56 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2.5 shadow-xl">
                <div className="mb-1.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                  Apply Text Color
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {TEXT_COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => {
                        setColorMenuOpen(false);
                        applySnippet(
                          `<span style="color:${sw.hex}">`,
                          "</span>",
                          "colored text"
                        );
                      }}
                      className="flex items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] hover:bg-[var(--bg-tertiary)]"
                    >
                      <span
                        style={{ backgroundColor: sw.hex }}
                        className="h-3 w-3 rounded-full"
                      />
                      <span>{sw.name}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-1.5 border-t border-[var(--border-color)] pt-2">
                  <input
                    type="color"
                    value={customColorHex}
                    onChange={(e) => setCustomColorHex(e.target.value)}
                    className="h-6 w-7 cursor-pointer rounded bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setColorMenuOpen(false);
                      applySnippet(
                        `<span style="color:${customColorHex}">`,
                        "</span>",
                        "colored text"
                      );
                    }}
                    className="flex-1 rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white"
                  >
                    Apply Custom
                  </button>
                </div>
              </div>
            )}
          </div>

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
            title="Blockquote / Callout"
            onClick={() => applySnippet("> [!info] Note\n> ", "", "Callout text")}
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

          {/* Templates Dropdown */}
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
              <div className="absolute left-0 top-8 z-30 w-64 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-1.5 shadow-xl">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                  Starter Templates
                </div>
                {STARTER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setTemplateMenuOpen(false);
                      applySnippet(renderStarterTemplate(tpl, note?.title));
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
                  >
                    <span>{tpl.icon}</span>
                    <span className="truncate">{tpl.name}</span>
                  </button>
                ))}
                {templates.length > 0 && (
                  <>
                    <div className="my-1 border-t border-[var(--border-color)]" />
                    <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                      Vault Templates ({settings.templatesFolder}/)
                    </div>
                    {templates.map((tpl) => (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => handleInsertTemplate(tpl)}
                        className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
                      >
                        {tpl.split("/").pop()?.replace(/\.md$/i, "")}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mode Switcher & Page Options */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)]">
            {isSaving ? "Saving..." : isLocked ? "Locked" : "Saved"}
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
                ? "text-[#D49A3A]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isBookmarked ? "fill-[#D49A3A]" : ""}`} />
          </button>

          <button
            type="button"
            title="Version History"
            onClick={async () => {
              const next = !historyOpen;
              setHistoryOpen(next);
              if (next) {
                try {
                  const list = await nexusApi.listNoteVersions(path);
                  setVersions(list);
                } catch {
                  setVersions([]);
                }
              }
            }}
            className={`rounded p-1.5 transition ${
              historyOpen
                ? "bg-[var(--accent)]/20 text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <History className="h-3.5 w-3.5" />
          </button>

          {historyOpen && (
            <div className="relative">
              <div className="absolute right-0 top-8 z-30 w-64 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2.5 text-xs shadow-xl">
                <div className="mb-1.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                  Snapshot History
                </div>
                {versions.length === 0 ? (
                  <p className="py-2 text-[11px] text-[var(--text-muted)]">
                    No saved snapshots yet. Edits are automatically snapshotted on save.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1 overflow-y-auto">
                    {versions.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-2 rounded bg-[var(--bg-primary)] px-2 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium capitalize text-[var(--text-primary)]">
                            {v.reason.replace(/-/g, " ")}
                          </div>
                          <div className="truncate text-[10px] text-[var(--text-muted)]">
                            {v.createdAt.replace("T", " ").slice(0, 19)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await restoreNoteVersion(v.id);
                            setHistoryOpen(false);
                          }}
                          className="shrink-0 rounded bg-[var(--accent)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/30"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            title="Export Markdown"
            onClick={handleExportMarkdown}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          {/* Notion-Style Page Customization Menu */}
          <div className="relative">
            <button
              type="button"
              title="Page Style & Width"
              onClick={() => setPageMenuOpen((v) => !v)}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {pageMenuOpen && (
              <div className="absolute right-0 top-8 z-30 w-56 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2.5 text-xs shadow-xl space-y-2.5">
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                    Font Style
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["sans", "serif", "mono"] as const).map((fs) => (
                      <button
                        key={fs}
                        type="button"
                        onClick={() => updateNoteMeta({ fontStyle: fs })}
                        className={`rounded py-1 capitalize ${
                          pageFontStyle === fs
                            ? "bg-[var(--accent)] text-white"
                            : "bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {fs}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between border-t border-[var(--border-color)] pt-2">
                  <span>Full Width Page</span>
                  <input
                    type="checkbox"
                    checked={isFullWidth}
                    onChange={(e) =>
                      updateNoteMeta({ fullWidth: e.target.checked })
                    }
                    className="accent-[var(--accent)]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    updateNoteMeta({ locked: !isLocked });
                    setPageMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded bg-[var(--bg-primary)] px-2.5 py-1.5 hover:bg-[var(--bg-tertiary)]"
                >
                  <span>{isLocked ? "Unlock Page" : "Lock Page"}</span>
                  {isLocked ? (
                    <Unlock className="h-3.5 w-3.5 text-[#C93B4B]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={startRenameFile}
                  className="flex w-full items-center justify-between rounded bg-[var(--bg-primary)] px-2.5 py-1.5 hover:bg-[var(--bg-tertiary)]"
                >
                  <span>Rename File</span>
                  <Pencil className="h-3.5 w-3.5 text-[var(--accent)]" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {conflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C93B4B]/50 bg-[#C93B4B]/15 px-4 py-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#E04F5F]" />
            <span>
              <strong>External Conflict:</strong> {path} was modified on disk outside this editor. Auto-save is paused to prevent silent data loss.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => resolveNoteConflict(path, "reload")}
              className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1 font-medium hover:border-[var(--accent)]"
            >
              Reload Disk Version
            </button>
            <button
              type="button"
              onClick={() => resolveNoteConflict(path, "overwrite")}
              className="rounded-md bg-[#C93B4B] px-2.5 py-1 font-medium text-white hover:opacity-90"
            >
              Keep My Edits (Overwrite)
            </button>
          </div>
        </div>
      )}

      {/* Notion-Style Cover Banner & Page Controls Strip */}
      <div className="relative shrink-0 border-b border-[var(--border-color)]/60">
        {coverBg && (
          <div
            style={{ background: coverBg }}
            className="h-20 w-full transition-all"
          />
        )}
        <div
          style={{ maxWidth: effectiveWidth }}
          className="mx-auto flex flex-wrap items-center justify-between gap-2 px-7 py-2"
        >
          <div className="flex items-center gap-2">
            {pageIcon && <span className="text-xl leading-none">{pageIcon}</span>}

            <div className="relative">
              <button
                type="button"
                onClick={() => setIconMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
              >
                <Smile className="h-3 w-3" /> {pageIcon ? "Icon" : "Add Icon"}
              </button>
              {iconMenuOpen && (
                <div className="absolute left-0 top-7 z-30 flex w-56 flex-wrap gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2 shadow-xl">
                  {PAGE_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => {
                        updateNoteMeta({ icon: ic });
                        setIconMenuOpen(false);
                      }}
                      className="rounded p-1.5 text-base hover:bg-[var(--bg-tertiary)]"
                    >
                      {ic}
                    </button>
                  ))}
                  {pageIcon && (
                    <button
                      type="button"
                      onClick={() => {
                        updateNoteMeta({ icon: "" });
                        setIconMenuOpen(false);
                      }}
                      className="w-full rounded py-1 text-[11px] text-[#E04F5F] hover:bg-[var(--bg-tertiary)]"
                    >
                      Remove Icon
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setCoverMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
              >
                <ImageIcon className="h-3 w-3" />{" "}
                {pageCover ? "Cover" : "Add Cover"}
              </button>
              {coverMenuOpen && (
                <div className="absolute left-0 top-7 z-30 w-56 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2 shadow-xl space-y-1.5">
                  {Object.entries(COVER_PRESETS).map(([key, val]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        updateNoteMeta({ cover: key });
                        setCoverMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
                    >
                      <span
                        style={{ background: val.style }}
                        className="h-3.5 w-6 rounded"
                      />
                      <span>{val.label}</span>
                    </button>
                  ))}
                  {pageCover && (
                    <button
                      type="button"
                      onClick={() => {
                        updateNoteMeta({ cover: "" });
                        setCoverMenuOpen(false);
                      }}
                      className="w-full rounded py-1 text-[11px] text-[#E04F5F] hover:bg-[var(--bg-tertiary)]"
                    >
                      Remove Cover
                    </button>
                  )}
                </div>
              )}
            </div>

            {renamingFile ? (
              <form onSubmit={submitRenameFile} className="inline-flex items-center gap-1">
                <input
                  autoFocus
                  value={renameFileInput}
                  onChange={(e) => setRenameFileInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingFile(false);
                  }}
                  placeholder="File name..."
                  className="w-40 rounded bg-[var(--bg-primary)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] outline-none ring-1 ring-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="rounded bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-white"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                title="Rename note file"
                onClick={startRenameFile}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
              >
                <Pencil className="h-3 w-3" /> Rename File
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {typeof fm.status === "string" && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                {fm.status}
              </span>
            )}
            {typeof fm.date === "string" && (
              <span className="rounded-full bg-[var(--crimson-soft)] px-2 py-0.5 text-[#E04F5F]">
                {fm.date}
              </span>
            )}
            {fm.amount !== undefined && (
              <span className="rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-[#D49A3A]">
                ${String(fm.amount)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Editor or Reading Surface */}
      {settings.editorMode === "reading" ? (
        <div className="flex-1 overflow-y-auto px-7 py-6">
          <div
            style={{
              maxWidth: effectiveWidth,
              fontSize: `${settings.fontSize}px`,
              fontFamily: effectiveFont,
            }}
            className="mx-auto"
          >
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
