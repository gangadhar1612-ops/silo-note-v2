import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, Filter, Maximize2, Minimize2, Network, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { normalizeLinkTitle } from '../editor/links/linkUtils';
import { db, type FolderRecord, type StoredDocumentRecord } from '../storage/db';
import { useVaultStore, useWorkspaceStore } from '../state/useStores';

interface KnowledgeGraphViewProps {
  onSelectDoc: (docId: string) => void;
}

interface GraphNode {
  id: string;
  title: string;
  folderId: string | null;
  color: string;
  wordCount: number;
  degree: number;
  x: number;
  y: number;
  radius: number;
  tags: string[];
}

interface GraphEdge {
  source: string;
  target: string;
}

export function buildKnowledgeGraphLayout(
  documents: StoredDocumentRecord[],
  folders: FolderRecord[],
  options?: { maxNodes?: number; searchQuery?: string; folderFilter?: string | null },
): {
  nodes: GraphNode[];
  edges: GraphEdge[];
  totalActiveCount: number;
  clusteredDown: boolean;
} {
  const maxNodes = options?.maxNodes ?? 250;
  const q = (options?.searchQuery ?? '').trim().toLowerCase();
  const folderFilter = options?.folderFilter ?? null;

  const activeDocs = documents.filter((d) => {
    if (d.deletedAt || d.archivedAt) return false;
    if (folderFilter && (d.folderId ?? null) !== folderFilter) return false;
    if (q) {
      const inTitle = (d.title || '').toLowerCase().includes(q);
      const inTags = (d.tags ?? []).some((t) => t.toLowerCase().includes(q));
      const inLinks = (d.internalLinks ?? []).some((l) => l.toLowerCase().includes(q));
      if (!inTitle && !inTags && !inLinks) return false;
    }
    return true;
  });

  const folderMap = new Map<string, FolderRecord>();
  for (const f of folders) {
    if (!f.deletedAt) folderMap.set(f.id, f);
  }

  const docByNormTitle = new Map<string, StoredDocumentRecord>();
  for (const d of activeDocs) {
    const norm = normalizeLinkTitle(d.title || '');
    if (norm && !docByNormTitle.has(norm)) {
      docByNormTitle.set(norm, d);
    }
  }

  // Compute adjacency & degree before clustering
  const degreeMap = new Map<string, number>();
  const rawEdges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const d of activeDocs) {
    degreeMap.set(d.id, degreeMap.get(d.id) ?? 0);
    for (const targetTitle of d.internalLinks ?? []) {
      const target = docByNormTitle.get(normalizeLinkTitle(targetTitle));
      if (target && target.id !== d.id) {
        const key = d.id < target.id ? `${d.id}->${target.id}` : `${target.id}->${d.id}`;
        if (!edgeKeys.has(key)) {
          edgeKeys.add(key);
          rawEdges.push({ source: d.id, target: target.id });
          degreeMap.set(d.id, (degreeMap.get(d.id) ?? 0) + 1);
          degreeMap.set(target.id, (degreeMap.get(target.id) ?? 0) + 1);
        }
      }
    }
  }

  const clusteredDown = activeDocs.length > maxNodes;
  const displayDocs = clusteredDown
    ? [...activeDocs]
        .sort(
          (a, b) =>
            (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0) ||
            b.wordCount - a.wordCount ||
            b.updatedAt - a.updatedAt,
        )
        .slice(0, maxNodes)
    : activeDocs;

  const visibleIdSet = new Set(displayDocs.map((d) => d.id));
  const edges = rawEdges.filter((e) => visibleIdSet.has(e.source) && visibleIdSet.has(e.target));

  // Deterministic radial-cluster placement grouped by notebook
  const clusterKeys = Array.from(new Set(displayDocs.map((d) => d.folderId ?? '__root__')));
  const centerX = 480;
  const centerY = 320;
  const clusterRadius = clusterKeys.length > 1 ? 175 : 0;

  const clusterCenters = new Map<string, { x: number; y: number }>();
  clusterKeys.forEach((key, idx) => {
    const angle = (idx / Math.max(1, clusterKeys.length)) * Math.PI * 2 - Math.PI / 2;
    clusterCenters.set(key, {
      x: centerX + Math.cos(angle) * clusterRadius,
      y: centerY + Math.sin(angle) * (clusterRadius * 0.78),
    });
  });

  const nodesByCluster = new Map<string, StoredDocumentRecord[]>();
  for (const d of displayDocs) {
    const key = d.folderId ?? '__root__';
    const arr = nodesByCluster.get(key) ?? [];
    arr.push(d);
    nodesByCluster.set(key, arr);
  }

  const nodes: GraphNode[] = [];
  for (const [clusterKey, list] of nodesByCluster.entries()) {
    const center = clusterCenters.get(clusterKey) ?? { x: centerX, y: centerY };
    const sortedList = [...list].sort((a, b) => (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0));
    sortedList.forEach((doc, idx) => {
      const ring = Math.floor(idx / 8);
      const posInRing = idx % 8;
      const countInRing = Math.min(8, sortedList.length - ring * 8);
      const angle = (posInRing / Math.max(1, countInRing)) * Math.PI * 2 + ring * 0.45;
      const dist = sortedList.length === 1 ? 0 : 42 + ring * 46;
      const deg = degreeMap.get(doc.id) ?? 0;
      const wordScale = Math.min(10, Math.sqrt(Math.max(1, doc.wordCount)) * 0.25);
      const radius = Math.round(7 + wordScale + Math.min(10, deg * 2));
      const folder = doc.folderId ? folderMap.get(doc.folderId) : undefined;

      nodes.push({
        id: doc.id,
        title: doc.title || 'Untitled Document',
        folderId: doc.folderId ?? null,
        color: folder?.color || '#3730A3',
        wordCount: doc.wordCount,
        degree: deg,
        x: Math.round(center.x + Math.cos(angle) * dist),
        y: Math.round(center.y + Math.sin(angle) * dist),
        radius,
        tags: doc.tags ?? [],
      });
    });
  }

  // Light spring relaxation pass (deterministic, zero layout thrash)
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  for (let iter = 0; iter < 14; iter++) {
    for (const e of edges) {
      const a = nodeMap.get(e.source);
      const b = nodeMap.get(e.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const pull = (dist - 120) * 0.04;
      a.x += (dx / dist) * pull;
      a.y += (dy / dist) * pull;
      b.x -= (dx / dist) * pull;
      b.y -= (dy / dist) * pull;
    }
  }

  return {
    nodes,
    edges,
    totalActiveCount: activeDocs.length,
    clusteredDown,
  };
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({ onSelectDoc }) => {
  const { setActiveView } = useWorkspaceStore();
  const { unlockedVaultIds } = useVaultStore();

  const documents = useLiveQuery(() => db.documents.toArray(), [], [] as StoredDocumentRecord[]);
  const folders = useLiveQuery(() => db.folders.toArray(), [], [] as FolderRecord[]);

  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const unlockedDocs = useMemo(() => {
    const lockedVaults = new Set(
      folders.filter((f) => f.isVault && !unlockedVaultIds.includes(f.id)).map((f) => f.id),
    );
    return documents.filter((d) => !d.vaultId || !lockedVaults.has(d.vaultId));
  }, [documents, folders, unlockedVaultIds]);

  const graph = useMemo(
    () =>
      buildKnowledgeGraphLayout(unlockedDocs, folders, {
        maxNodes: 250,
        searchQuery: search,
        folderFilter: folderFilter === 'all' ? null : folderFilter,
      }),
    [unlockedDocs, folders, search, folderFilter],
  );

  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const hoveredNode = hoveredId ? nodeById.get(hoveredId) ?? null : null;
  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!hoveredId) return set;
    set.add(hoveredId);
    for (const e of graph.edges) {
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [graph.edges, hoveredId]);

  const activeFolders = useMemo(
    () => folders.filter((f) => !f.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    [folders],
  );

  const openDocument = (docId: string) => {
    onSelectDoc(docId);
    setActiveView('editor');
  };

  return (
    <main className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--silo-canvas)]">
      {/* Header Controls */}
      <div className="border-b border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-[var(--silo-accent)]" />
            <h1 className="text-base font-bold tracking-tight text-[var(--silo-ink)]">
              Private Knowledge Graph
            </h1>
          </div>
          <p className="text-xs text-[var(--silo-muted)] mt-0.5">
            {graph.totalActiveCount} notes · {graph.edges.length} connections via{' '}
            <code className="font-mono">[[Wiki Links]]</code>
            {graph.clusteredDown && ` · Showing top ${graph.nodes.length} connected notes`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--silo-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter nodes or tags..."
              className="border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 pl-8 pr-3 py-1.5 text-xs text-[var(--silo-ink)] focus:border-[var(--silo-accent)] focus:outline-none w-48"
            />
          </div>

          <div className="inline-flex items-center gap-1 border border-[var(--silo-border)] bg-neutral-50 dark:bg-neutral-900 px-2 py-1 text-xs">
            <Filter className="w-3.5 h-3.5 text-[var(--silo-muted)]" />
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              aria-label="Filter graph by notebook"
              className="bg-transparent text-[var(--silo-ink)] focus:outline-none"
            >
              <option value="all">All Notebooks</option>
              {activeFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="hidden md:flex items-center border border-[var(--silo-border)]">
            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Zoom out graph"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] tabular-nums text-[var(--silo-muted)]">
              {Math.round(zoomScale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Zoom in graph"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setPan({ x: 0, y: 0 });
              }}
              className="border-l border-[var(--silo-border)] p-1.5 text-[var(--silo-ink)] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Reset view"
              title="Reset zoom and pan"
            >
              {zoomScale === 1 ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Graph Viewport */}
      {graph.nodes.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <Network className="w-8 h-8 text-[var(--silo-muted)] mb-3" />
          <p className="text-sm font-semibold text-[var(--silo-ink)]">No notes match this filter yet.</p>
          <p className="mt-1 text-xs text-[var(--silo-muted)] max-w-sm">
            Create notes and link them together with <code className="font-mono">[[Note Title]]</code>{' '}
            to map how your thoughts connect.
          </p>
        </div>
      ) : (
        <div className="relative flex-1 flex flex-col md:flex-row min-h-0">
          {/* Interactive SVG Canvas (Desktop & Tablet) */}
          <div
            className="hidden sm:block relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing select-none"
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-graph-node]')) return;
              setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
            }}
            onMouseMove={(e) => {
              if (!dragging) return;
              setPan({
                x: dragging.origX + (e.clientX - dragging.startX),
                y: dragging.origY + (e.clientY - dragging.startY),
              });
            }}
            onMouseUp={() => setDragging(null)}
            onMouseLeave={() => setDragging(null)}
          >
            <svg
              viewBox="0 0 960 640"
              className="w-full h-full"
              role="img"
              aria-label="Knowledge graph of connected notes"
            >
              <g
                transform={`translate(${480 + pan.x}, ${320 + pan.y}) scale(${zoomScale}) translate(-480, -320)`}
              >
                {graph.edges.map((edge, idx) => {
                  const s = nodeById.get(edge.source);
                  const t = nodeById.get(edge.target);
                  if (!s || !t) return null;
                  const highlighted =
                    hoveredId !== null && (edge.source === hoveredId || edge.target === hoveredId);
                  const dimmed = hoveredId !== null && !highlighted;
                  return (
                    <line
                      key={`${edge.source}-${edge.target}-${idx}`}
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      stroke={highlighted ? 'var(--silo-accent)' : 'currentColor'}
                      strokeOpacity={dimmed ? 0.08 : highlighted ? 0.85 : 0.25}
                      strokeWidth={highlighted ? 2 : 1.2}
                    />
                  );
                })}

                {graph.nodes.map((node) => {
                  const isHovered = hoveredId === node.id;
                  const isNeighbor = connectedIds.has(node.id);
                  const dimmed = hoveredId !== null && !isNeighbor;
                  return (
                    <g
                      key={node.id}
                      data-graph-node="true"
                      transform={`translate(${node.x}, ${node.y})`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => openDocument(node.id)}
                    >
                      <circle
                        r={isHovered ? node.radius + 3 : node.radius}
                        fill={node.color}
                        fillOpacity={dimmed ? 0.25 : 0.88}
                        stroke="var(--silo-surface)"
                        strokeWidth={isHovered ? 3 : 1.5}
                      />
                      <text
                        y={node.radius + 13}
                        textAnchor="middle"
                        className="fill-[var(--silo-ink)] text-[10px] font-medium pointer-events-none"
                        fillOpacity={dimmed ? 0.25 : 0.9}
                      >
                        {node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Hover Summary Inspector */}
            {hoveredNode && (
              <div className="pointer-events-none absolute bottom-4 left-4 max-w-xs border border-[var(--silo-border)] bg-[var(--silo-surface)] p-3 text-xs shadow-sm">
                <div className="font-bold text-[var(--silo-ink)] truncate">{hoveredNode.title}</div>
                <div className="mt-1 flex items-center gap-2 text-[11px] font-mono text-[var(--silo-muted)]">
                  <span>{hoveredNode.wordCount} words</span>
                  <span>·</span>
                  <span>{hoveredNode.degree} connections</span>
                </div>
                {hoveredNode.tags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {hoveredNode.tags.slice(0, 4).map((t) => (
                      <span
                        key={t}
                        className="border border-[var(--silo-border)] px-1.5 py-0.5 text-[10px] text-[var(--silo-muted)]"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-1.5 text-[11px] text-[var(--silo-accent)] font-medium">
                  Click node to open in editor
                </div>
              </div>
            )}
          </div>

          {/* Mobile / Accessible Compact Connected List */}
          <div className="w-full sm:w-72 border-t sm:border-t-0 sm:border-l border-[var(--silo-border)] bg-[var(--silo-surface)] overflow-y-auto p-3 space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--silo-muted)] px-1 pb-1">
              Notes &amp; Connections ({graph.nodes.length})
            </div>
            {[...graph.nodes]
              .sort((a, b) => b.degree - a.degree || b.wordCount - a.wordCount)
              .map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => openDocument(node.id)}
                  className={`w-full flex items-center justify-between gap-2 border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    hoveredId === node.id
                      ? 'border-[var(--silo-accent)] bg-[var(--silo-accent-soft)]'
                      : 'border-[var(--silo-border)] hover:border-[var(--silo-accent)]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0"
                      style={{ backgroundColor: node.color }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--silo-ink)] truncate">
                        {node.title}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--silo-muted)]">
                        {node.degree} links · {node.wordCount}w
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[var(--silo-muted)]" />
                </button>
              ))}
          </div>
        </div>
      )}
    </main>
  );
};
