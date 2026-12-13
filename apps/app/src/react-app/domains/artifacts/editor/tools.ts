/** Named tool registry for the book editor.
 *
 * The user's "hacete tools para editar todo" requirement: every edit and
 * every action is a named, discoverable tool instead of scattered inline
 * handlers. Tools are pure data; `applyEditorTool` is a pure content
 * transform, so the same registry drives the palette, the context menu and
 * agent-invoked events (`openwork-editor-tool`).
 */

export type EditorToolGroup = "estructura" | "diagramas" | "bloques" | "salida" | "vista";

export type EditorTool = {
  id: string;
  name: string;
  description: string;
  group: EditorToolGroup;
  keywords: string;
  /** MDX/Markdown inserted at the cursor. Omitted for action tools. */
  snippet?: string;
  /** Where to place the caret relative to the inserted snippet. */
  caretOffset?: number;
};

export const EDITOR_TOOL_EVENT = "openwork-editor-tool";

export type EditorToolRequest = {
  toolId: string;
  instanceId?: string;
  tabId?: string;
};

export const GROUP_LABELS: Readonly<Record<EditorToolGroup, string>> = {
  estructura: "Estructura",
  diagramas: "Diagramas",
  bloques: "Bloques",
  salida: "Salida",
  vista: "Vista",
};

/** Every tool has its own name. Instances have their own names too (identity.ts). */
export const EDITOR_TOOLS: readonly EditorTool[] = [
  { id: "chapter", name: "Nuevo capítulo", description: "Inserta un capítulo de nivel 1 con texto de ejemplo", group: "estructura", keywords: "capitulo h1 titulo seccion", snippet: "# Nuevo capítulo\n\nEscribe aquí el contenido del capítulo.\n" },
  { id: "section", name: "Nueva sección", description: "Inserta una sección de nivel 2", group: "estructura", keywords: "seccion h2 subtitulo", snippet: "## Nueva sección\n\nEscribe aquí.\n" },
  { id: "subsection", name: "Nuevo apartado", description: "Inserta un apartado de nivel 3", group: "estructura", keywords: "apartado h3", snippet: "### Nuevo apartado\n\nTexto.\n" },
  { id: "page-break", name: "Salto de página", description: "Fuerza un salto de hoja en el PDF", group: "estructura", keywords: "salto pagina hoja break", snippet: '<div style="page-break-after: always"></div>\n' },
  { id: "front-matter", name: "Metadatos del libro", description: "Inserta front matter YAML con título, autor e idioma", group: "estructura", keywords: "yaml titulo autor portada metadatos", snippet: '---\ntitle: "Título del libro"\nauthor: "Autor"\nlanguage: es\n---\n\n' },
  { id: "toc", name: "Generar índice", description: "Reconstruye el índice a partir de los títulos", group: "estructura", keywords: "indice toc tabla contenidos" },

  { id: "diagram-mermaid", name: "Diagrama Mermaid", description: "Bloque de texto → SVG estático", group: "diagramas", keywords: "mermaid svg flujo grafo", snippet: "```mermaid\ngraph LR\n  A[Inicio] --> B[Fin]\n```\n" },
  { id: "diagram-d2", name: "Diagrama D2", description: "Bloque de texto → estático (subconjunto)", group: "diagramas", keywords: "d2 arquitectura estatico", snippet: "```d2\nentrada -> proceso: petición\nproceso -> salida: respuesta\n```\n" },
  { id: "diagram-flow", name: "Diagrama React Flow", description: "Componente JSX interactivo (zoom, drag, clic)", group: "diagramas", keywords: "react flow jsx interactivo nodos", snippet: '<FlowDiagram nodes=\'[{"id":"1","label":"Inicio","x":0,"y":0},{"id":"2","label":"Fin","x":240,"y":0}]\' edges=\'[{"from":"1","to":"2"}]\' caption="Flujo" />\n' },
  { id: "diagram-whiteboard", name: "Pizarra de solo lectura", description: "SVG de Excalidraw embebido, sin edición", group: "diagramas", keywords: "excalidraw pizarra whiteboard svg", snippet: '<Whiteboard svg="<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'320\' height=\'120\'><rect width=\'320\' height=\'120\' fill=\'#fff\'/><rect x=\'20\' y=\'30\' width=\'120\' height=\'60\' rx=\'10\' fill=\'#dbeafe\' stroke=\'#475569\'/></svg>" caption="Boceto" />\n' },

  { id: "callout", name: "Nota destacada", description: "Inserta una cita o llamada de atención", group: "bloques", keywords: "nota cita blockquote llamada", snippet: "> **Nota.** Escribe aquí la aclaración.\n" },
  { id: "table", name: "Tabla", description: "Inserta una tabla de tres columnas", group: "bloques", keywords: "tabla columnas filas", snippet: "| Elemento | Descripción | Dónde |\n| --- | --- | --- |\n| A | Texto | Capítulo 1 |\n| B | Texto | Capítulo 2 |\n" },
  { id: "code", name: "Bloque de código", description: "Inserta un bloque cercado con lenguaje", group: "bloques", keywords: "codigo code fence", snippet: "```python\n# Escribe aquí el código\n```\n" },
  { id: "formula", name: "Fórmula", description: "Inserta una fórmula en notación ASCII", group: "bloques", keywords: "formula matematica ascii", snippet: "```text\nsimilitud_coseno(u, v) = (u · v) / (||u|| * ||v||)\n```\n" },
  { id: "bold", name: "Negrita", description: "Envuelve la selección en **negrita**", group: "bloques", keywords: "negrita bold enfasis" },
  { id: "italic", name: "Cursiva", description: "Envuelve la selección en *cursiva*", group: "bloques", keywords: "cursiva italic" },

  { id: "export-pdf", name: "Exportar PDF", description: "Maestro de impresión A4 con hojas numeradas", group: "salida", keywords: "pdf imprimir exportar" },
  { id: "export-docx", name: "Exportar Word", description: "DOCX con los diagramas como SVG", group: "salida", keywords: "docx word exportar" },
  { id: "export-html", name: "Exportar HTML", description: "HTML de impresión autónomo", group: "salida", keywords: "html impresion exportar" },
  { id: "copy-reference", name: "Copiar referencia", description: "Copia la referencia de esta instancia para el chat", group: "salida", keywords: "referencia copiar chat instancia" },

  { id: "view-preview", name: "Vista previa", description: "Muestra el documento interpretado", group: "vista", keywords: "preview vista interpretar" },
  { id: "view-source", name: "Editar fuente", description: "Edita el MDX como texto", group: "vista", keywords: "fuente texto mdx editar" },
  { id: "view-blocks", name: "Editar en bloques", description: "Abre el editor BlockNote + Mantine", group: "vista", keywords: "bloques blocknote mantine" },
  { id: "page-format", name: "Formato de hoja", description: "Cambia A4, Carta, A5 o personalizado", group: "vista", keywords: "a4 hoja formato pagina carta" },
  { id: "theme", name: "Cambiar tema", description: "Alterna tema claro y oscuro del documento", group: "vista", keywords: "tema claro oscuro dark" },
  { id: "outline", name: "Índice de títulos", description: "Abre el panel de índice y herramientas", group: "vista", keywords: "indice outline titulos" },
];

export function findEditorTool(id: string): EditorTool | undefined {
  return EDITOR_TOOLS.find(tool => tool.id === id);
}

export type ToolApplyResult = { content: string; caret: number };

/** Pure content transform for the insert/wrap tools. Returns null for action
 *  tools or unknown ids, so the caller can dispatch them separately. */
export function applyEditorTool(content: string, toolId: string, start: number, end: number): ToolApplyResult | null {
  const tool = findEditorTool(toolId);
  if (!tool) return null;
  const selection = content.slice(start, end);

  if (tool.id === "bold" || tool.id === "italic") {
    const marker = tool.id === "bold" ? "**" : "*";
    const wrapped = `${marker}${selection || "texto"}${marker}`;
    const next = `${content.slice(0, start)}${wrapped}${content.slice(end)}`;
    return { content: next, caret: start + marker.length + (selection || "texto").length };
  }

  if (!tool.snippet) return null;
  const before = content.slice(0, start);
  const after = content.slice(end);
  const lead = before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
  const tail = after && !after.startsWith("\n") ? "\n" : "";
  const insertion = `${lead}${tool.snippet}${tail}`;
  const next = `${before}${insertion}${after}`;
  return { content: next, caret: start + lead.length + (tool.caretOffset ?? tool.snippet.length) };
}

/** Tools that insert content (used by the palette and the agent event). */
export function isInsertTool(tool: EditorTool): boolean {
  return Boolean(tool.snippet) || tool.id === "bold" || tool.id === "italic";
}
