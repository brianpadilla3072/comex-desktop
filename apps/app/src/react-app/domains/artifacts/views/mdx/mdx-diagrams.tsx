/** @jsxImportSource react */
/** Interpreted MDX diagrams in the integrated viewer.
 *
 * Four kinds, matching the authoring spectrum:
 *  - mermaid     → static SVG (the app's existing Mermaid renderer, with zoom
 *                  and "Download SVG"); no code from the document is executed.
 *  - d2          → static SVG drawn from a documented subset, no compiler.
 *  - excalidraw  → read-only whiteboard: the exported SVG, never the editor.
 *  - flow        → interactive React Flow graph (zoom, drag, click for detail).
 *
 * Every kind also has a static SVG counterpart in `mdx-graph.ts`, which is what
 * PDF and DOCX embed. One diagram, one model, three surfaces.
 */

import { useMemo, useState } from "react";
import DOMPurify from "dompurify";
import { Background, Controls, MiniMap, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { MarkdownBlock } from "@/react-app/domains/session/surface/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MdxBlock } from "./mdx-blocks";
import { diagramGraph, diagramToSvg, escapeXml } from "./mdx-graph";
import "@xyflow/react/dist/style.css";

type DiagramBlock = Extract<MdxBlock, { type: "diagram" }>;

const KIND_LABELS: Readonly<Record<DiagramBlock["kind"], string>> = {
  mermaid: "Mermaid · SVG estático",
  d2: "D2 · estático",
  flow: "React Flow · interactivo",
  excalidraw: "Pizarra · solo lectura",
};

/** SVG from the document is untrusted: strip scripts, external refs and events. */
function sanitizeSvg(svg: string): string {
  if (typeof DOMPurify.sanitize !== "function") return "";
  return DOMPurify.sanitize(svg, {
    ALLOW_UNKNOWN_PROTOCOLS: false,
    FORBID_ATTR: ["href", "src", "xlink:href"],
    FORBID_TAGS: ["a", "embed", "foreignObject", "iframe", "image", "object", "script", "use"],
    USE_PROFILES: { svg: true, svgFilters: true },
  });
}

function StaticSvg({ svg, label }: { svg: string; label: string }) {
  const clean = useMemo(() => sanitizeSvg(svg), [svg]);
  if (!clean) return <p className="text-xs text-muted-foreground">No se pudo mostrar el SVG del diagrama.</p>;
  return (
    <figure className="my-4 rounded-md border border-border bg-white p-3" data-testid="mdx-static-diagram" aria-label={label}>
      <div className="overflow-auto">
        <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`} alt={label} className="mx-auto max-w-full" style={{ maxHeight: "520px" }} />
      </div>
      <figcaption className="mt-2 text-xs text-muted-foreground">{label}</figcaption>
    </figure>
  );
}

function FlowDiagram({ block }: { block: DiagramBlock }) {
  const graph = useMemo(() => diagramGraph(block), [block]);
  const [selected, setSelected] = useState<string | null>(null);
  const nodes: Node[] = useMemo(() => graph.nodes.map(node => ({
    id: node.id,
    position: { x: node.column * 232, y: node.row * 100 },
    data: { label: node.label },
    style: {
      width: 168,
      padding: "10px 12px",
      borderRadius: 8,
      border: "1px solid #94a3b8",
      background: node.kind === "input" ? "#dbeafe" : node.kind === "output" ? "#dcfce7" : "#f1f5f9",
      color: "#1e293b",
      fontSize: 12,
      textAlign: "center",
    },
  })), [graph.nodes]);
  const edges: Edge[] = useMemo(() => graph.edges.map((edge, index) => ({
    id: `e-${index}`,
    source: edge.from,
    target: edge.to,
    label: edge.label,
    animated: false,
  })), [graph.edges]);

  if (graph.nodes.length === 0) {
    return <StaticSvg svg={diagramToSvg(block)} label={KIND_LABELS.flow} />;
  }
  return (
    <figure className="my-4 rounded-md border border-border bg-background" data-testid="mdx-flow-diagram" aria-label={KIND_LABELS.flow}>
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Badge variant="outline">{KIND_LABELS.flow}</Badge>
        <span className="text-xs text-muted-foreground">Arrastrá los nodos, usa la rueda para zoom y haz clic para ver el detalle.</span>
      </div>
      <div style={{ height: Math.min(460, Math.max(240, (Math.max(...graph.nodes.map(n => n.row)) + 1) * 100 + 60)) }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          onNodeClick={(_, node) => setSelected(node.id)}
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </div>
      <figcaption className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
        {selected ? `Nodo seleccionado: ${escapeXml(selected)}` : (block.caption ?? "Haz clic en un nodo para ver su identificador.")}
      </figcaption>
    </figure>
  );
}

export function MdxDiagramView({ block }: { block: DiagramBlock }) {
  if (block.kind === "flow") return <FlowDiagram block={block} />;
  if (block.kind === "mermaid") {
    // Reuse the app's real Mermaid renderer: static SVG, zoom and SVG download.
    return (
      <div data-testid="mdx-mermaid-diagram" className="my-4">
        <MarkdownBlock text={`\`\`\`mermaid\n${block.code}\n\`\`\``} />
      </div>
    );
  }
  const svg = block.kind === "excalidraw" && block.svg ? sanitizeSvg(block.svg) : diagramToSvg(block);
  return (
    <div data-testid="mdx-static-diagram-wrap">
      <StaticSvg svg={svg} label={block.caption ?? KIND_LABELS[block.kind]} />
      {block.kind === "excalidraw" && !block.svg ? (
        <p className="text-xs text-muted-foreground">Para una pizarra completa, pasa el SVG exportado de Excalidraw en la prop <code>svg</code>.</p>
      ) : null}
    </div>
  );
}

export function MdxOpaqueBlock({ block }: { block: Extract<MdxBlock, { type: "component" | "directive" }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-3 rounded-md border border-dashed border-border bg-muted/20 p-3" data-testid="mdx-opaque-block">
      <div className="flex items-center gap-2">
        <Badge variant="outline">{block.type === "directive" ? "Directiva MDX" : `Componente ${block.name}`}</Badge>
        <span className="text-xs text-muted-foreground">Se conserva sin ejecutar; el código no se interpreta por seguridad.</span>
        <Button type="button" variant="ghost" size="sm" className="ml-auto h-7 px-2" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Ocultar" : "Ver código"}
        </Button>
      </div>
      {open ? <pre className="mt-2 overflow-auto rounded bg-background p-2 text-xs"><code>{block.source}</code></pre> : null}
    </div>
  );
}
