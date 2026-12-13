import React, { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import {
  EyeOff,
  Filter,
  GitFork,
  RefreshCw,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { nexusApi } from "../services/tauriClient";
import { isLowResourceEffective, useNexusStore } from "../store/useNexusStore";
import type { GraphData, GraphNode } from "../types/nexus";

interface GraphViewProps {
  localRoot?: string | null;
  compact?: boolean;
}

interface SimNode extends d3.SimulationNodeDatum, GraphNode {}
interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  isEmbed: boolean;
}

export const GraphView: React.FC<GraphViewProps> = ({
  localRoot = null,
  compact = false,
}) => {
  const { openNote, createNote, tags, settings, systemProfile } = useNexusStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const zoomControlsRef = useRef<{
    zoomBy: (factor: number) => void;
    reset: () => void;
  } | null>(null);

  const [graphData, setGraphData] = useState<GraphData>({
    nodes: [],
    edges: [],
  });
  const [depth, setDepth] = useState<number>(localRoot ? 2 : 1);
  const [hideOrphans, setHideOrphans] = useState(false);
  const [includeUnresolved, setIncludeUnresolved] = useState(true);
  const [nodeLimit, setNodeLimit] = useState<number>(compact ? 150 : 300);
  const [searchText, setSearchText] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchGraph = async () => {
    setLoading(true);
    try {
      const data = await nexusApi.getGraphData({
        localRoot,
        depth,
        hideOrphans,
        includeUnresolved,
        tagFilter: tagFilter || null,
        folderFilter: folderFilter || null,
      });
      setGraphData(data);
    } catch (e) {
      console.error("Graph load error", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGraph();
  }, [localRoot, depth, hideOrphans, includeUnresolved, tagFilter, folderFilter]);

  const filteredData = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    let candidateNodes = q
      ? graphData.nodes.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            n.path.toLowerCase().includes(q)
        )
      : graphData.nodes;

    const totalNodes = candidateNodes.length;
    if (nodeLimit > 0 && candidateNodes.length > nodeLimit) {
      candidateNodes = [...candidateNodes]
        .sort((a, b) => {
          if (localRoot && a.path === localRoot) return -1;
          if (localRoot && b.path === localRoot) return 1;
          return b.linkCount - a.linkCount;
        })
        .slice(0, nodeLimit);
    }

    const keptIds = new Set(candidateNodes.map((n) => n.id));
    return {
      nodes: candidateNodes,
      edges: graphData.edges.filter(
        (e) => keptIds.has(e.source) && keptIds.has(e.target)
      ),
      totalNodes,
    };
  }, [graphData, searchText, nodeLimit, localRoot]);

  const hoveredNode = useMemo(
    () =>
      hoveredId ? filteredData.nodes.find((n) => n.id === hoveredId) ?? null : null,
    [hoveredId, filteredData.nodes]
  );

  const lowResource = isLowResourceEffective(settings, systemProfile);
  const useCanvasRenderer = lowResource || filteredData.nodes.length > 350;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 400;

    const nodes: SimNode[] = filteredData.nodes.map((n) => ({ ...n }));
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const links: SimLink[] = [];
    for (const e of filteredData.edges) {
      const s = nodeById.get(e.source);
      const t = nodeById.get(e.target);
      if (s && t) {
        links.push({ source: s, target: t, isEmbed: e.isEmbed });
      }
    }

    const adjacency = new Map<string, Set<string>>();
    for (const l of links) {
      const sid = (l.source as SimNode).id;
      const tid = (l.target as SimNode).id;
      if (!adjacency.has(sid)) adjacency.set(sid, new Set());
      if (!adjacency.has(tid)) adjacency.set(tid, new Set());
      adjacency.get(sid)!.add(tid);
      adjacency.get(tid)!.add(sid);
    }

    const simulation = d3
      .forceSimulation<SimNode>(nodes)
      .alphaDecay(useCanvasRenderer ? 0.06 : 0.0228)
      .force(
        "link",
        d3
          .forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance(compact ? 65 : 100)
      )
      .force("charge", d3.forceManyBody().strength(compact ? -140 : -220))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force(
        "collision",
        d3.forceCollide<SimNode>().radius((d) => 12 + Math.min(d.linkCount * 2, 16))
      );

    if (useCanvasRenderer) {
      const canvasEl = canvasRef.current;
      if (!canvasEl) {
        simulation.stop();
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvasEl.width = width * dpr;
      canvasEl.height = height * dpr;
      canvasEl.style.width = `${width}px`;
      canvasEl.style.height = `${height}px`;
      const ctx = canvasEl.getContext("2d");
      if (!ctx) {
        simulation.stop();
        return;
      }

      let transform = d3.zoomIdentity;
      let localHoverId: string | null = null;

      const draw = () => {
        ctx.save();
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        ctx.scale(dpr, dpr);
        ctx.translate(transform.x, transform.y);
        ctx.scale(transform.k, transform.k);

        const accent = settings.accentColor || "#2E7D5B";
        const neighbors = localHoverId ? adjacency.get(localHoverId) ?? new Set<string>() : null;
        for (const l of links) {
          const s = l.source as SimNode;
          const t = l.target as SimNode;
          const active = localHoverId && (s.id === localHoverId || t.id === localHoverId);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(s.x ?? 0, s.y ?? 0);
          ctx.lineTo(t.x ?? 0, t.y ?? 0);
          if (active) {
            ctx.shadowColor = accent;
            ctx.shadowBlur = 10;
            ctx.strokeStyle = accent;
            ctx.lineWidth = 2.2 / Math.max(transform.k, 0.5);
          } else {
            ctx.strokeStyle =
              "rgba(100,116,139," + (localHoverId ? "0.1" : "0.45") + ")";
            ctx.lineWidth = 1 / Math.max(transform.k, 0.5);
          }
          ctx.stroke();
          ctx.restore();
        }

        const showLabels = transform.k >= 0.9 || nodes.length <= 250;
        ctx.font = `${compact ? 10 : 11}px sans-serif`;
        ctx.textAlign = "center";

        for (const n of nodes) {
          const x = n.x ?? 0;
          const y = n.y ?? 0;
          const r = 4.5 + Math.min(n.linkCount * 1.2, 10);
          const isHovered = n.id === localHoverId;
          const highlighted = !localHoverId || isHovered || Boolean(neighbors?.has(n.id));
          ctx.save();
          ctx.globalAlpha = highlighted ? (n.isUnresolved ? 0.55 : 0.95) : 0.18;
          if (isHovered || (localRoot && n.path === localRoot)) {
            ctx.shadowColor = localRoot && n.path === localRoot ? "#f59e0b" : accent;
            ctx.shadowBlur = isHovered ? 14 : 8;
          }
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle =
            localRoot && n.path === localRoot
              ? "#f59e0b"
              : n.isUnresolved
              ? "#64748b"
              : n.isOrphan
              ? "#475569"
              : accent;
          ctx.fill();
          ctx.restore();
          if (showLabels || isHovered) {
            ctx.globalAlpha = highlighted ? 0.95 : 0.2;
            ctx.fillStyle = settings.theme === "light" ? "#1e293b" : "#cbd5e1";
            ctx.fillText(n.title, x, y + r + 11);
          }
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      };

      const canvasSel = d3.select(canvasEl);
      const zoom = d3
        .zoom<HTMLCanvasElement, unknown>()
        .scaleExtent([0.1, 5])
        .on("zoom", (event) => {
          transform = event.transform;
          draw();
        });
      canvasSel.call(zoom);
      zoomControlsRef.current = {
        zoomBy: (factor: number) =>
          canvasSel.transition().duration(180).call(zoom.scaleBy, factor),
        reset: () =>
          canvasSel.transition().duration(200).call(zoom.transform, d3.zoomIdentity),
      };

      const pickNode = (clientX: number, clientY: number): SimNode | null => {
        const rect = canvasEl.getBoundingClientRect();
        const gx = (clientX - rect.left - transform.x) / transform.k;
        const gy = (clientY - rect.top - transform.y) / transform.k;
        for (let i = nodes.length - 1; i >= 0; i--) {
          const n = nodes[i];
          const r = 6 + Math.min(n.linkCount * 1.2, 10);
          const dx = (n.x ?? 0) - gx;
          const dy = (n.y ?? 0) - gy;
          if (dx * dx + dy * dy <= r * r * 1.5) return n;
        }
        return null;
      };

      canvasEl.onmousemove = (ev) => {
        const hit = pickNode(ev.clientX, ev.clientY);
        const nextId = hit?.id ?? null;
        if (nextId !== localHoverId) {
          localHoverId = nextId;
          setHoveredId(nextId);
          canvasEl.style.cursor = nextId ? "pointer" : "grab";
          draw();
        }
      };
      canvasEl.onclick = (ev) => {
        const hit = pickNode(ev.clientX, ev.clientY);
        if (!hit) return;
        if (hit.isUnresolved) createNote(`${hit.title}.md`);
        else openNote(hit.path);
      };

      simulation.on("tick", draw);
      return () => {
        simulation.stop();
        canvasEl.onmousemove = null;
        canvasEl.onclick = null;
      };
    }

    const svgEl = svgRef.current;
    if (!svgEl) {
      simulation.stop();
      return;
    }

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const defs = svg.append("defs");
    const glowFilter = defs
      .append("filter")
      .attr("id", "nexus-glow")
      .attr("x", "-40%")
      .attr("y", "-40%")
      .attr("width", "180%")
      .attr("height", "180%");
    glowFilter
      .append("feGaussianBlur")
      .attr("stdDeviation", "3")
      .attr("result", "coloredBlur");
    const merge = glowFilter.append("feMerge");
    merge.append("feMergeNode").attr("in", "coloredBlur");
    merge.append("feMergeNode").attr("in", "SourceGraphic");

    const g = svg.append("g");

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.15, 5])
      .on("zoom", (event) => {
        g.attr("transform", event.transform.toString());
      });
    svg.call(zoom);
    zoomControlsRef.current = {
      zoomBy: (factor: number) =>
        svg.transition().duration(180).call(zoom.scaleBy, factor),
      reset: () =>
        svg.transition().duration(200).call(zoom.transform, d3.zoomIdentity),
    };

    const linkSelection = g
      .append("g")
      .attr("stroke-opacity", 0.55)
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke", "#64748b")
      .attr("stroke-width", 1.3)
      .attr("stroke-dasharray", (d) => (d.isEmbed ? "4 3" : null));

    const nodeSelection = g
      .append("g")
      .selectAll<SVGGElement, SimNode>("g")
      .data(nodes)
      .join("g")
      .style("cursor", "pointer")
      .on("mouseenter", (_, d) => setHoveredId(d.id))
      .on("mouseleave", () => setHoveredId(null))
      .on("click", (_, d) => {
        if (d.isUnresolved) {
          createNote(`${d.title}.md`);
        } else {
          openNote(d.path);
        }
      })
      .call(
        d3
          .drag<SVGGElement, SimNode>()
          .on("start", (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on("drag", (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on("end", (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    nodeSelection
      .append("circle")
      .attr("r", (d) => 5 + Math.min(d.linkCount * 1.4, 12))
      .attr("fill", (d) => {
        if (localRoot && d.path === localRoot) return "#f59e0b";
        if (d.isUnresolved) return "#64748b";
        if (d.isOrphan) return "#475569";
        return settings.accentColor || "#6366f1";
      })
      .attr("fill-opacity", (d) => (d.isUnresolved ? 0.55 : 0.92))
      .attr("stroke", (d) => (d.isUnresolved ? "#94a3b8" : "#e2e8f0"))
      .attr("stroke-dasharray", (d) => (d.isUnresolved ? "2 2" : null))
      .attr("stroke-width", 1.2);

    nodeSelection
      .append("text")
      .text((d) => d.title)
      .attr("x", 0)
      .attr("y", (d) => 14 + Math.min(d.linkCount * 1.4, 12))
      .attr("text-anchor", "middle")
      .attr("font-size", compact ? "10px" : "11px")
      .attr("fill", settings.theme === "light" ? "#1e293b" : "#cbd5e1")
      .style("pointer-events", "none");

    simulation.on("tick", () => {
      linkSelection
        .attr("x1", (d) => (d.source as SimNode).x ?? 0)
        .attr("y1", (d) => (d.source as SimNode).y ?? 0)
        .attr("x2", (d) => (d.target as SimNode).x ?? 0)
        .attr("y2", (d) => (d.target as SimNode).y ?? 0);

      nodeSelection.attr(
        "transform",
        (d) => `translate(${d.x ?? 0},${d.y ?? 0})`
      );
    });

    // Apply hover highlight
    svg.on("mousemove.highlight", null);
    (svgEl as unknown as { __updateHighlight?: (id: string | null) => void }).__updateHighlight =
      (activeId: string | null) => {
        if (!activeId) {
          nodeSelection.attr("opacity", 1).attr("filter", null);
          linkSelection
            .attr("stroke-opacity", 0.55)
            .attr("stroke", "#64748b")
            .attr("stroke-width", 1.3)
            .attr("filter", null);
          return;
        }
        const neighbors = adjacency.get(activeId) ?? new Set<string>();
        nodeSelection
          .attr("opacity", (d) =>
            d.id === activeId || neighbors.has(d.id) ? 1 : 0.18
          )
          .attr("filter", (d) => (d.id === activeId ? "url(#nexus-glow)" : null));
        linkSelection
          .attr("stroke-opacity", (d) => {
            const s = (d.source as SimNode).id;
            const t = (d.target as SimNode).id;
            return s === activeId || t === activeId ? 0.95 : 0.08;
          })
          .attr("stroke-width", (d) => {
            const s = (d.source as SimNode).id;
            const t = (d.target as SimNode).id;
            return s === activeId || t === activeId ? 2.2 : 1.1;
          })
          .attr("stroke", (d) => {
            const s = (d.source as SimNode).id;
            const t = (d.target as SimNode).id;
            return s === activeId || t === activeId
              ? settings.accentColor || "#6366f1"
              : "#64748b";
          })
          .attr("filter", (d) => {
            const s = (d.source as SimNode).id;
            const t = (d.target as SimNode).id;
            return s === activeId || t === activeId ? "url(#nexus-glow)" : null;
          });
      };

    return () => {
      simulation.stop();
    };
  }, [filteredData, localRoot, compact, settings.accentColor, settings.theme, useCanvasRenderer]);

  useEffect(() => {
    const fn = (
      svgRef.current as unknown as { __updateHighlight?: (id: string | null) => void } | null
    )?.__updateHighlight;
    if (fn) fn(hoveredId);
  }, [hoveredId]);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-primary)]">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2">
        <div className="flex items-center gap-2">
          <GitFork className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {localRoot
              ? `Local Graph (${localRoot.replace(/\.md$/i, "")})`
              : "Global Knowledge Graph"}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">
            {filteredData.nodes.length}
            {filteredData.totalNodes > filteredData.nodes.length
              ? `/${filteredData.totalNodes}`
              : ""}{" "}
            nodes · {filteredData.edges.length} edges
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!compact && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Find node..."
                  className="w-36 rounded bg-[var(--bg-primary)] py-1 pl-6 pr-2 text-xs outline-none ring-1 ring-[var(--border-color)] focus:ring-[var(--accent)]"
                />
              </div>

              <div className="relative">
                <Filter className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="rounded bg-[var(--bg-primary)] py-1 pl-6 pr-2 text-xs outline-none ring-1 ring-[var(--border-color)]"
                >
                  <option value="">All Tags</option>
                  {tags.map((t) => (
                    <option key={t.tag} value={t.tag}>
                      #{t.tag} ({t.count})
                    </option>
                  ))}
                </select>
              </div>

              <input
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                placeholder="Folder filter..."
                className="w-28 rounded bg-[var(--bg-primary)] px-2 py-1 text-xs outline-none ring-1 ring-[var(--border-color)]"
              />
            </>
          )}

          {localRoot && (
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <span>Depth: {depth}</span>
              <input
                type="range"
                min={1}
                max={4}
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
                className="w-16 accent-[var(--accent)]"
              />
            </label>
          )}

          <button
            type="button"
            onClick={() => setHideOrphans((v) => !v)}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ring-1 transition ${
              hideOrphans
                ? "bg-[var(--accent)]/20 text-[var(--accent)] ring-[var(--accent)]"
                : "text-[var(--text-secondary)] ring-[var(--border-color)]"
            }`}
          >
            <EyeOff className="h-3 w-3" /> Hide Orphans
          </button>

          <button
            type="button"
            onClick={() => setIncludeUnresolved((v) => !v)}
            className={`rounded px-2 py-1 text-[11px] ring-1 transition ${
              includeUnresolved
                ? "bg-[var(--accent)]/20 text-[var(--accent)] ring-[var(--accent)]"
                : "text-[var(--text-secondary)] ring-[var(--border-color)]"
            }`}
          >
            Unresolved
          </button>

          <select
            title="Node budget limit for fast rendering"
            value={nodeLimit}
            onChange={(e) => setNodeLimit(Number(e.target.value))}
            className="rounded bg-[var(--bg-primary)] px-1.5 py-1 text-[11px] outline-none ring-1 ring-[var(--border-color)]"
          >
            <option value={150}>Top 150</option>
            <option value={300}>Top 300</option>
            <option value={0}>All nodes</option>
          </select>

          <div className="inline-flex items-center overflow-hidden rounded border border-[var(--border-color)] bg-[var(--bg-primary)]">
            <button
              type="button"
              title="Zoom out"
              onClick={() => zoomControlsRef.current?.zoomBy(0.8)}
              className="p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Reset view"
              onClick={() => zoomControlsRef.current?.reset()}
              className="border-x border-[var(--border-color)] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Zoom in"
              onClick={() => zoomControlsRef.current?.zoomBy(1.25)}
              className="p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            title="Refresh graph"
            onClick={fetchGraph}
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* SVG or Canvas Graph */}
      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        {filteredData.nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            No notes to visualize yet. Create linked notes using [[Note Name]] syntax.
          </div>
        ) : useCanvasRenderer ? (
          <canvas ref={canvasRef} className="h-full w-full" />
        ) : (
          <svg ref={svgRef} className="h-full w-full" />
        )}

        {hoveredNode && (
          <div className="pointer-events-none absolute bottom-3 left-3 max-w-xs rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)]/95 px-3 py-2 shadow-lg backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {hoveredNode.title}
              </span>
              <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                {hoveredNode.linkCount} links
              </span>
            </div>
            <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
              {hoveredNode.isUnresolved
                ? "Unresolved link — click node to create"
                : hoveredNode.folder || "Vault root"}
            </p>
            {hoveredNode.tags.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {hoveredNode.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag}
                    className="rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
