import { describe, expect, test } from "bun:test";
import { diagramGraph, diagramToSvg, escapeXml, graphToSvg, parseD2Graph, parseMermaidGraph } from "../src/react-app/domains/artifacts/views/mdx/mdx-graph";
import type { MdxBlock } from "../src/react-app/domains/artifacts/views/mdx/mdx-blocks";

const diagram = (over: Partial<Extract<MdxBlock, { type: "diagram" }>>): Extract<MdxBlock, { type: "diagram" }> => ({
  type: "diagram", kind: "mermaid", source: "", code: "", ...over,
});

describe("modelo de grafos compartido", () => {
  test("Mermaid subset produce nodos, aristas y etiquetas", () => {
    const graph = parseMermaidGraph("graph LR\n  A[Ingesta] --> B[Índice]\n  B -->|consulta| C[Respuesta]");
    expect(graph.nodes.length).toBe(3);
    expect(graph.edges.length).toBe(2);
    expect(graph.edges[1]?.label).toBe("consulta");
    expect(graph.direction).toBe("LR");
    expect(graph.nodes[0]?.label).toBe("Ingesta");
  });

  test("D2 subset produce nodos y aristas etiquetadas", () => {
    const graph = parseD2Graph("entrada -> validador: petición\nvalidador -> store: registro");
    expect(graph.nodes.length).toBe(3);
    expect(graph.edges.length).toBe(2);
    expect(graph.edges[0]?.label).toBe("petición");
  });

  test("el SVG es determinista y escapa etiquetas del documento", () => {
    const graph = { nodes: [{ id: "a", label: "<script>x</script>", column: 0, row: 0 }], edges: [], direction: "TD" as const };
    const svg = graphToSvg(graph);
    expect(svg).toContain("<svg");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("javascript:");
    expect(graphToSvg(graph)).toBe(svg);
  });

  test("el parser Mermaid no deja pasar código ejecutable en las etiquetas", () => {
    const svg = graphToSvg(parseMermaidGraph('graph TD\n  A["<script>alert(1)</script>"] --> B'));
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("alert(1)");
  });

  test("sin caption dentro del SVG: evita texto cortado por el viewBox", () => {
    const svg = graphToSvg(parseMermaidGraph("graph TD\n A --> B"));
    expect(svg).not.toContain("Subconjunto");
    expect(svg).not.toContain("<figcaption>");
  });

  test("escapeXml cubre los cinco caracteres", () => {
    expect(escapeXml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&apos;");
  });

  test("diagramToSvg cubre los 4 tipos, incluido el SVG embebido de pizarra", () => {
    for (const kind of ["mermaid", "d2", "flow", "excalidraw"] as const) {
      const svg = diagramToSvg(diagram({ kind, code: kind === "mermaid" ? "graph TD\nA --> B" : "a -> b" }));
      expect(svg.startsWith("<svg")).toBe(true);
    }
    const raw = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
    expect(diagramToSvg(diagram({ kind: "excalidraw", svg: raw }))).toBe(raw);
  });

  test("diagramGraph de Flow usa las posiciones dadas", () => {
    const graph = diagramGraph(diagram({
      kind: "flow",
      nodes: [{ id: "a", label: "A", x: 0, y: 0 }, { id: "b", label: "B", x: 232, y: 0 }],
      edges: [{ from: "a", to: "b" }],
    }));
    expect(graph.nodes.length).toBe(2);
    expect(graph.nodes[1]?.column).toBe(1);
    expect(graph.direction).toBe("LR");
  });

  test("grafo vacío cae a un SVG legible con el código fuente", () => {
    const svg = diagramToSvg(diagram({ kind: "d2", code: "sin aristas" }));
    expect(svg).toContain("sin aristas");
  });
});
