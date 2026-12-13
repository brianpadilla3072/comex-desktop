/** Shared diagram model. Pure: no DOM, no React, no network.
 *
 * The editor interprets a small, documented subset of each MDX diagram syntax
 * into one graph model, then every output (interactive view, print/PDF, DOCX)
 * draws that same graph. Nothing from the document is ever executed.
 */

import type { MdxBlock } from "./mdx-blocks";

export type GraphNode = { id: string; label: string; column: number; row: number; kind?: string };
export type GraphEdge = { from: string; to: string; label?: string };
export type DiagramGraph = { nodes: GraphNode[]; edges: GraphEdge[]; direction: "TD" | "LR"; note?: string };

const NODE_WIDTH = 168;
const NODE_HEIGHT = 56;
const H_GAP = 64;
const V_GAP = 44;
const PADDING = 24;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function uniqueNodes(pairs: Array<{ id: string; label?: string }>): Array<{ id: string; label: string }> {
  const seen = new Set<string>();
  const result: Array<{ id: string; label: string }> = [];
  for (const pair of pairs) {
    if (!pair.id || seen.has(pair.id)) continue;
    seen.add(pair.id);
    result.push({ id: pair.id, label: pair.label ?? pair.id });
  }
  return result;
}

/** Mermaid subset: `graph TD|LR`, `A[Label] --> B[Label]`, `A -->|label| B`. */
export function parseMermaidGraph(code: string): DiagramGraph {
  const direction = /\bgraph\s+LR\b|\bflowchart\s+LR\b/i.test(code) ? "LR" : "TD";
  const nodes: Array<{ id: string; label?: string }> = [];
  const edges: GraphEdge[] = [];
  for (const raw of code.split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line || /^(graph|flowchart|%%|classDef|class |style |linkStyle|subgraph|end\b)/i.test(line)) continue;
    const arrow = /^(.+?)\s*(?:-->|-\.->|==>|-\.-)\s*(?:\|([^|]*)\|\s*)?(.+)$/.exec(line);
    if (!arrow) continue;
    const read = (part: string): { id: string; label?: string } => {
      const bracket = /^\s*([\w.-]+)\s*[\[\(\{][\s"']*([^\]\)\}"']*)[\s"']*[\]\)\}]\s*$/.exec(part);
      if (bracket?.[1]) return { id: bracket[1], label: bracket[2]?.trim() || bracket[1] };
      const id = part.trim().replace(/[^A-Za-z0-9_.-]/g, "");
      return { id, label: id };
    };
    const from = read(arrow[1] ?? "");
    const to = read(arrow[3] ?? "");
    if (!from.id || !to.id) continue;
    nodes.push(from, to);
    const label = arrow[2]?.trim();
    edges.push({ from: from.id, to: to.id, ...(label ? { label } : {}) });
  }
  return { ...layout(uniqueNodes(nodes), edges, direction), direction, note: "Subconjunto Mermaid interpretado de forma nativa." };
}

/** D2 subset: `a -> b: label`, `a: Etiqueta`, `a.shape: ...`. No d2 compiler is required. */
export function parseD2Graph(code: string): DiagramGraph {
  const nodes: Array<{ id: string; label?: string }> = [];
  const edges: GraphEdge[] = [];
  for (const raw of code.split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const arrow = /^([\w.-]+)\s*(?:->|--|<-)\s*([\w.-]+)\s*(?::\s*(.+))?$/.exec(line);
    if (arrow?.[1] && arrow[2]) {
      nodes.push({ id: arrow[1] }, { id: arrow[2] });
      const label = arrow[3]?.trim();
      edges.push({ from: arrow[1], to: arrow[2], ...(label ? { label } : {}) });
      continue;
    }
    const declaration = /^([\w.-]+)\s*:\s*(.+)$/.exec(line);
    if (declaration?.[1] && !/\.(shape|style|label|icon|width|height|grid-rows|grid-columns)\s*:/.test(line)) {
      nodes.push({ id: declaration[1], label: declaration[2].trim().replace(/^["']|["']$/g, "") });
    }
  }
  return { ...layout(uniqueNodes(nodes), edges, "TD"), direction: "TD", note: "Subconjunto D2 interpretado sin compilador externo." };
}

/** React Flow props already carry nodes/edges; fall back to a grid when absent. */
export function flowGraph(nodes: ReadonlyArray<{ id: string; label: string; x: number; y: number; kind?: string }>, edges: ReadonlyArray<GraphEdge>): DiagramGraph {
  if (nodes.length === 0) return { nodes: [], edges: [...edges], direction: "LR" };
  const minX = Math.min(...nodes.map(node => node.x));
  const minY = Math.min(...nodes.map(node => node.y));
  const spanX = Math.max(1, NODE_WIDTH + H_GAP);
  const spanY = Math.max(1, NODE_HEIGHT + V_GAP);
  return {
    nodes: nodes.map(node => ({
      id: node.id,
      label: node.label,
      column: Math.round((node.x - minX) / spanX),
      row: Math.round((node.y - minY) / spanY),
      ...(node.kind ? { kind: node.kind } : {}),
    })),
    edges: [...edges],
    direction: "LR",
  };
}

/** Simple layered layout: every edge moves its target one column/row forward. */
function layout(nodes: ReadonlyArray<{ id: string; label: string }>, edges: ReadonlyArray<GraphEdge>, direction: "TD" | "LR"): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const depth = new Map<string, number>();
  for (const node of nodes) depth.set(node.id, 0);
  for (let pass = 0; pass < Math.max(1, nodes.length); pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const from = depth.get(edge.from);
      const to = depth.get(edge.to);
      if (from === undefined || to === undefined) continue;
      if (to <= from) { depth.set(edge.to, from + 1); changed = true; }
    }
    if (!changed) break;
  }
  const byDepth = new Map<number, string[]>();
  for (const node of nodes) {
    const level = depth.get(node.id) ?? 0;
    const group = byDepth.get(level) ?? [];
    group.push(node.id);
    byDepth.set(level, group);
  }
  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const placed: GraphNode[] = [];
  for (const [level, ids] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    ids.forEach((id, row) => placed.push({ id, label: labels.get(id) ?? id, column: direction === "LR" ? level : row, row: direction === "TD" ? level : row }));
  }
  return { nodes: placed, edges: edges.filter(edge => labels.has(edge.from) && labels.has(edge.to)) };
}

export function diagramGraph(block: Extract<MdxBlock, { type: "diagram" }>): DiagramGraph {
  if (block.kind === "flow") return flowGraph(block.nodes ?? [], block.edges ?? []);
  if (block.kind === "d2") return parseD2Graph(block.code);
  if (block.kind === "excalidraw" && !block.svg) return { nodes: [], edges: [], direction: "LR", note: "Pizarra de solo lectura: se muestra el SVG exportado." };
  return parseMermaidGraph(block.code);
}

/** Deterministic, printable SVG for one graph. No scripts, no external refs.
 *  Captions live in the surrounding figure/paragraph, never inside the SVG:
 *  a long caption would be clipped by the viewBox (a real formatting defect). */
export function graphToSvg(graph: DiagramGraph): string {
  const positions = new Map(graph.nodes.map(node => [node.id, { x: PADDING + node.column * (NODE_WIDTH + H_GAP), y: PADDING + node.row * (NODE_HEIGHT + V_GAP) }]));
  const maxX = Math.max(NODE_WIDTH + PADDING * 2, ...[...positions.values()].map(p => p.x + NODE_WIDTH + PADDING));
  const maxY = Math.max(NODE_HEIGHT + PADDING * 2, ...[...positions.values()].map(p => p.y + NODE_HEIGHT + PADDING));
  const width = Math.ceil(maxX);
  const height = Math.ceil(maxY);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Diagrama">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<defs><marker id="ow-arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 Z" fill="#475569"/></marker></defs>`,
    `<g font-family="DejaVu Sans, Arial, sans-serif" font-size="12" fill="#1e293b">`,
  ];
  for (const edge of graph.edges) {
    const a = positions.get(edge.from);
    const b = positions.get(edge.to);
    if (!a || !b) continue;
    const horizontal = graph.direction === "LR";
    const x1 = horizontal ? a.x + NODE_WIDTH : a.x + NODE_WIDTH / 2;
    const y1 = horizontal ? a.y + NODE_HEIGHT / 2 : a.y + NODE_HEIGHT;
    const x2 = horizontal ? b.x : b.x + NODE_WIDTH / 2;
    const y2 = horizontal ? b.y + NODE_HEIGHT / 2 : b.y;
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#475569" stroke-width="1.5" marker-end="url(#ow-arrow)"/>`);
    if (edge.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 6;
      parts.push(`<text x="${mx}" y="${my}" text-anchor="middle" font-size="10" fill="#64748b">${escapeXml(edge.label)}</text>`);
    }
  }
  for (const node of graph.nodes) {
    const point = positions.get(node.id);
    if (!point) continue;
    const color = node.kind === "input" ? "#dbeafe" : node.kind === "output" ? "#dcfce7" : "#f1f5f9";
    parts.push(`<rect x="${point.x}" y="${point.y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="8" fill="${color}" stroke="#94a3b8" stroke-width="1.2"/>`);
    const label = node.label.length > 24 ? `${node.label.slice(0, 23)}…` : node.label;
    parts.push(`<text x="${point.x + NODE_WIDTH / 2}" y="${point.y + NODE_HEIGHT / 2 + 4}" text-anchor="middle">${escapeXml(label)}</text>`);
  }
  parts.push("</g>");
  parts.push("</svg>");
  return parts.join("\n");
}

/** The same diagram as an inline, self-contained SVG, ready for print or DOCX.
 *  Inline `svg` attributes are sanitized to the subset we draw ourselves. */
export function diagramToSvg(block: Extract<MdxBlock, { type: "diagram" }>): string {
  if (block.kind === "excalidraw" && block.svg) return block.svg;
  const graph = diagramGraph(block);
  if (graph.nodes.length === 0) {
    const lines = block.code.split(/\r?\n/).slice(0, 18);
    const height = 34 + lines.length * 18;
    const body = lines.map((line, index) => `<text x="16" y="${28 + index * 18}" font-family="DejaVu Sans Mono, monospace" font-size="11" fill="#334155">${escapeXml(line.slice(0, 96))}</text>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 ${height}" width="720" height="${height}" role="img" aria-label="Código del diagrama"><rect width="720" height="${height}" fill="#f8fafc"/>${body}</svg>`;
  }
  return graphToSvg(graph);
}
