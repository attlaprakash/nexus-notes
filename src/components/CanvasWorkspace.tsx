import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  NodeResizer,
  Position,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Pencil,
  Plus,
  Save,
  StickyNote,
  Trash2,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { useNexusStore } from "../store/useNexusStore";
import type { FileEntry } from "../types/nexus";

interface CanvasCardData extends Record<string, unknown> {
  cardType: "text" | "note" | "image" | "link";
  title?: string;
  text?: string;
  notePath?: string;
  url?: string;
  imageUrl?: string;
  color?: string;
  onChangeData?: (id: string, patch: Partial<CanvasCardData>) => void;
  onOpenNote?: (path: string) => void;
  onDeleteNode?: (id: string) => void;
}

const CanvasCardNode: React.FC<NodeProps<Node<CanvasCardData>>> = ({
  id,
  data,
  selected,
}) => {
  return (
    <div
      style={{
        borderColor: data.color || (selected ? "var(--accent)" : "var(--border-color)"),
      }}
      className="flex h-full w-full flex-col overflow-hidden rounded-lg border-2 bg-[var(--bg-secondary)] shadow-lg"
    >
      <NodeResizer
        minWidth={180}
        minHeight={100}
        isVisible={selected}
        lineStyle={{ borderColor: "var(--accent)" }}
        handleStyle={{ backgroundColor: "var(--accent)", width: 8, height: 8 }}
      />
      <Handle type="target" position={Position.Top} className="!bg-[var(--accent)]" />
      <Handle type="target" position={Position.Left} className="!bg-[var(--accent)]" />

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-tertiary)] px-2.5 py-1.5 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {data.cardType === "note" && (
            <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          )}
          {data.cardType === "text" && (
            <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          )}
          {data.cardType === "image" && (
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}
          {data.cardType === "link" && (
            <Globe className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <input
            value={data.title ?? ""}
            onChange={(e) =>
              data.onChangeData?.(id, { title: e.target.value })
            }
            placeholder="Card title..."
            className="min-w-0 flex-1 bg-transparent font-medium text-[var(--text-primary)] outline-none"
          />
        </div>
        <div className="flex items-center gap-1">
          {data.cardType === "note" && data.notePath && (
            <button
              type="button"
              title="Open linked note"
              onClick={() => data.onOpenNote?.(data.notePath!)}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] hover:text-[var(--accent)]"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            title="Delete card"
            onClick={() => data.onDeleteNode?.(id)}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-400"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto p-2.5 text-xs">
        {data.cardType === "text" && (
          <textarea
            value={data.text ?? ""}
            onChange={(e) => data.onChangeData?.(id, { text: e.target.value })}
            placeholder="Write card notes..."
            className="h-full w-full resize-none bg-transparent text-xs leading-relaxed text-[var(--text-primary)] outline-none"
          />
        )}

        {data.cardType === "note" && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--accent)]">
              {data.notePath}
            </div>
            <p className="whitespace-pre-wrap text-[11px] text-[var(--text-secondary)]">
              {data.text || "Click open icon to view or edit full note."}
            </p>
          </div>
        )}

        {data.cardType === "image" && (
          <div className="flex h-full flex-col items-center justify-center gap-2">
            {data.imageUrl ? (
              <img
                src={data.imageUrl}
                alt={data.title || "Canvas image"}
                className="max-h-full max-w-full rounded object-contain"
              />
            ) : (
              <span className="text-[var(--text-muted)]">No image source</span>
            )}
          </div>
        )}

        {data.cardType === "link" && (
          <div className="space-y-2">
            <input
              value={data.url ?? ""}
              onChange={(e) => data.onChangeData?.(id, { url: e.target.value })}
              placeholder="https://..."
              className="w-full rounded bg-[var(--bg-primary)] px-2 py-1 text-xs outline-none ring-1 ring-[var(--border-color)]"
            />
            {data.url && /^https?:\/\//i.test(data.url.trim()) ? (
              <a
                href={data.url.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
              >
                <ExternalLink className="h-3 w-3" /> Open {data.url}
              </a>
            ) : data.url ? (
              <span className="text-[11px] text-amber-400">
                Only http:// and https:// URLs are allowed
              </span>
            ) : null}
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Bottom} className="!bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!bg-[var(--accent)]" />
    </div>
  );
};

const nodeTypes = { nexusCard: CanvasCardNode };

function flattenMarkdownPaths(entries: FileEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (e.isDir) out.push(...flattenMarkdownPaths(e.children));
    else if (e.extension === "md") out.push(e.path);
  }
  return out;
}

export const CanvasWorkspace: React.FC<{ path: string }> = ({ path }) => {
  const { fileTree, openNote, renameOrMove, settings, setToast } = useNexusStore();
  const [renamingCanvas, setRenamingCanvas] = useState(false);
  const [renameCanvasInput, setRenameCanvasInput] = useState("");
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CanvasCardData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loaded, setLoaded] = useState(false);
  const [notePickerOpen, setNotePickerOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState("");
  const [linkModalOpen, setLinkModalOpen] = useState(false);

  const notePaths = useMemo(() => flattenMarkdownPaths(fileTree), [fileTree]);

  const handleUpdateNodeData = useCallback(
    (id: string, patch: Partial<CanvasCardData>) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, ...patch } } : n
        )
      );
    },
    [setNodes]
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    },
    [setNodes, setEdges]
  );

  const attachHandlers = useCallback(
    (rawNodes: Node<CanvasCardData>[]): Node<CanvasCardData>[] =>
      rawNodes.map((n) => ({
        ...n,
        type: "nexusCard",
        data: {
          ...n.data,
          onChangeData: handleUpdateNodeData,
          onOpenNote: (p: string) => openNote(p),
          onDeleteNode: handleDeleteNode,
        },
      })),
    [handleUpdateNodeData, handleDeleteNode, openNote]
  );

  useEffect(() => {
    setLoaded(false);
    nexusApi
      .readCanvas(path)
      .then((raw) => {
        const parsed = JSON.parse(raw);
        setNodes(attachHandlers(parsed.nodes ?? []));
        setEdges(parsed.edges ?? []);
        setLoaded(true);
      })
      .catch(() => {
        setNodes([]);
        setEdges([]);
        setLoaded(true);
      });
  }, [path, attachHandlers, setNodes, setEdges]);

  const saveCanvas = useCallback(
    async (silent = true) => {
      if (!loaded) return;
      const serializableNodes = nodes.map((n) => {
        const { onChangeData, onOpenNote, onDeleteNode, ...cleanData } = n.data;
        return { ...n, data: cleanData };
      });
      await nexusApi.saveCanvas(
        path,
        JSON.stringify({ nodes: serializableNodes, edges }, null, 2)
      );
      if (!silent) setToast("Canvas layout saved");
    },
    [loaded, nodes, edges, path, setToast]
  );

  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      saveCanvas(true).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [nodes, edges, loaded, saveCanvas]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            animated: false,
            style: { stroke: settings.accentColor, strokeWidth: 2 },
          },
          eds
        )
      );
    },
    [setEdges, settings.accentColor]
  );

  const addTextCard = () => {
    const id = `card-${Date.now()}`;
    const newNode: Node<CanvasCardData> = {
      id,
      type: "nexusCard",
      position: { x: 120 + nodes.length * 30, y: 120 + nodes.length * 25 },
      style: { width: 260, height: 180 },
      data: {
        cardType: "text",
        title: "Note Card",
        text: "",
        onChangeData: handleUpdateNodeData,
        onOpenNote: (p) => openNote(p),
        onDeleteNode: handleDeleteNode,
      },
    };
    setNodes((nds) => [...nds, newNode]);
  };

  const addNoteCard = async (notePath: string) => {
    setNotePickerOpen(false);
    let preview = "";
    try {
      const doc = await nexusApi.readNote(notePath);
      preview = doc.content.slice(0, 320);
    } catch {
      preview = "";
    }
    const id = `note-${Date.now()}`;
    const title = notePath.split("/").pop()?.replace(/\.md$/i, "") ?? notePath;
    const newNode: Node<CanvasCardData> = {
      id,
      type: "nexusCard",
      position: { x: 160 + nodes.length * 30, y: 140 + nodes.length * 25 },
      style: { width: 280, height: 210 },
      data: {
        cardType: "note",
        title,
        notePath,
        text: preview,
        onChangeData: handleUpdateNodeData,
        onOpenNote: (p) => openNote(p),
        onDeleteNode: handleDeleteNode,
      },
    };
    setNodes((nds) => [...nds, newNode]);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      await nexusApi.saveAttachmentBase64(
        settings.attachmentsFolder,
        file.name,
        dataUrl
      );
      const id = `img-${Date.now()}`;
      setNodes((nds) => [
        ...nds,
        {
          id,
          type: "nexusCard",
          position: { x: 200, y: 180 },
          style: { width: 280, height: 220 },
          data: {
            cardType: "image",
            title: file.name,
            imageUrl: dataUrl,
            onChangeData: handleUpdateNodeData,
            onOpenNote: (p) => openNote(p),
            onDeleteNode: handleDeleteNode,
          },
        },
      ]);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const addWebLinkCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkUrlInput.trim()) return;
    const id = `link-${Date.now()}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "nexusCard",
        position: { x: 220, y: 200 },
        style: { width: 260, height: 150 },
        data: {
          cardType: "link",
          title: "Web Resource",
          url: linkUrlInput.trim(),
          onChangeData: handleUpdateNodeData,
          onOpenNote: (p) => openNote(p),
          onDeleteNode: handleDeleteNode,
        },
      },
    ]);
    setLinkUrlInput("");
    setLinkModalOpen(false);
  };

  return (
    <div className="relative flex h-full w-full flex-col bg-[var(--bg-primary)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
          {renamingCanvas ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const trimmed = renameCanvasInput.trim();
                setRenamingCanvas(false);
                if (!trimmed) return;
                const parts = path.split("/");
                parts.pop();
                const prefix = parts.length > 0 ? `${parts.join("/")}/` : "";
                const withExt = trimmed.toLowerCase().endsWith(".canvas")
                  ? trimmed
                  : `${trimmed}.canvas`;
                const nextPath = trimmed.includes("/") ? withExt : `${prefix}${withExt}`;
                if (nextPath !== path) {
                  await renameOrMove(path, nextPath);
                }
              }}
              className="inline-flex items-center gap-1"
            >
              <input
                autoFocus
                value={renameCanvasInput}
                onChange={(e) => setRenameCanvasInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenamingCanvas(false);
                }}
                className="w-40 rounded bg-[var(--bg-primary)] px-2 py-0.5 text-xs outline-none ring-1 ring-[var(--accent)]"
              />
              <button
                type="submit"
                className="rounded bg-[var(--accent)] px-2 py-0.5 text-[11px] text-white"
              >
                Save
              </button>
            </form>
          ) : (
            <>
              <span>Canvas: {path}</span>
              <button
                type="button"
                title="Rename Canvas File"
                onClick={() => {
                  const name = path.split("/").pop() ?? path;
                  setRenameCanvasInput(name.replace(/\.canvas$/i, ""));
                  setRenamingCanvas(true);
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
              >
                <Pencil className="h-3 w-3" /> Rename
              </button>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={addTextCard}
            className="inline-flex items-center gap-1 rounded bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs hover:bg-[var(--accent)]/20"
          >
            <Plus className="h-3.5 w-3.5" /> Text Card
          </button>
          <button
            type="button"
            onClick={() => setNotePickerOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs hover:bg-[var(--accent)]/20"
          >
            <FileText className="h-3.5 w-3.5" /> Add Note
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs hover:bg-[var(--accent)]/20">
            <ImageIcon className="h-3.5 w-3.5" /> Add Image
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setLinkModalOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs hover:bg-[var(--accent)]/20"
          >
            <Globe className="h-3.5 w-3.5" /> Add Web Link
          </button>
          <button
            type="button"
            onClick={() => saveCanvas(false)}
            className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
          >
            <Save className="h-3.5 w-3.5" /> Save
          </button>
        </div>
      </div>

      {/* Popovers */}
      {notePickerOpen && (
        <div className="absolute right-40 top-12 z-30 max-h-64 w-64 overflow-y-auto rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2 shadow-xl">
          <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
            Select Note to Embed
          </div>
          {notePaths.length === 0 ? (
            <div className="py-3 text-center text-xs text-[var(--text-muted)]">
              No notes available.
            </div>
          ) : (
            notePaths.map((np) => (
              <button
                key={np}
                type="button"
                onClick={() => addNoteCard(np)}
                className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-tertiary)]"
              >
                {np.replace(/\.md$/i, "")}
              </button>
            ))
          )}
        </div>
      )}

      {linkModalOpen && (
        <form
          onSubmit={addWebLinkCard}
          className="absolute right-20 top-12 z-30 flex w-72 items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] p-2 shadow-xl"
        >
          <input
            autoFocus
            value={linkUrlInput}
            onChange={(e) => setLinkUrlInput(e.target.value)}
            placeholder="https://example.com"
            className="flex-1 rounded bg-[var(--bg-primary)] px-2 py-1 text-xs outline-none ring-1 ring-[var(--border-color)]"
          />
          <button
            type="submit"
            className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white"
          >
            Add
          </button>
        </form>
      )}

      {/* Infinite Flow Canvas */}
      <div className="flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          fitView
          colorMode={settings.theme}
        >
          <Background gap={20} size={1} />
          <Controls />
          <MiniMap
            nodeColor={settings.accentColor}
            maskColor="rgba(0,0,0,0.35)"
          />
        </ReactFlow>
      </div>
    </div>
  );
};
