/** @jsxImportSource react */
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Blocks, BookOpen, Check, ChevronDown, ChevronUp, Copy, Download, Eye, FilePlus2, Link2, ListOrdered, ListTree, Maximize2, MessageSquare, Minimize2, Moon,
  PanelRightClose, Pencil, Printer, RotateCcw, Search, Settings2, Sun, Trash2, WrapText, ZoomIn, ZoomOut,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { MarkdownBlock } from "../../session/surface/markdown";
import type { ArtifactAudit, ArtifactMetadata, ArtifactSourceRef, DocComment } from "../types";
import { mdxToMarkdown } from "./mdx-to-markdown";
import { blocksToOutlineMarkdown, diagramCounts, interpretMdx } from "./mdx/mdx-blocks";
import type { MdxBlock } from "./mdx/mdx-blocks";
import { EDITOR_NAME, buildTabReference, editorInstanceId, editorInstanceName, formatTabReference } from "../editor/identity";
import { DEFAULT_PAGE_FORMAT, PAGE_FORMATS, type PageFormat } from "../editor/page-formats";
import { EDITOR_TOOL_EVENT, applyEditorTool, findEditorTool, isInsertTool } from "../editor/tools";
import { registerEditorInstance, startEditorInstanceBridge } from "../editor/editor-registry";
import { SheetIndicator } from "../editor/SheetIndicator";
import { EditorToolPalette } from "../editor/EditorToolPalette";
import "./doc-view.css";

const MdxDiagramView = lazy(() => import("./mdx/mdx-diagrams").then(module => ({ default: module.MdxDiagramView })));
const MdxBlockEditor = lazy(() => import("./mdx/mdx-block-editor"));

type ViewerState = NonNullable<ArtifactMetadata["viewer"]>;
type DocViewProps = {
  content: string;
  format?: "md" | "mdx";
  viewer?: ViewerState;
  title?: string;
  /** Stable tab id from the panel. When present, the editor instance shares
   *  its identity with the tab, so a copied reference resolves to this view. */
  instanceId?: string;
  /** Workspace file/URL behind the tab, included in the copied reference. */
  resource?: string;
  comments?: DocComment[];
  sources?: ArtifactSourceRef[];
  audit?: ArtifactAudit;
  onContentChange?: (content: string) => void;
  onViewerChange?: (patch: ViewerState) => void;
  onCommentsChange?: (comments: DocComment[]) => void;
  className?: string;
};

type Heading = { level: number; text: string; line: number };
type BookMeta = { title?: string; author?: string; language?: string; goal?: number };

function headingsOf(markdown: string): Heading[] {
  const headings: Heading[] = [];
  let fence: string | null = null;
  markdown.split(/\r?\n/).forEach((line, index) => {
    const marker = /^(`{3,}|~{3,})/.exec(line.trimStart())?.[1]?.[0] ?? null;
    if (marker) {
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      return;
    }
    if (fence) return;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line.trim());
    if (match) headings.push({ level: match[1].length, text: match[2].trim(), line: index + 1 });
  });
  return headings;
}

function parseBookMeta(markdown: string): BookMeta {
  const m = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return {};
  const meta: BookMeta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const value = kv[2].replace(/^["']|["']$/g, "").trim();
    if (key === "title") meta.title = value;
    if (key === "author" || key === "authors") meta.author = value;
    if (key === "language" || key === "lang") meta.language = value;
    if (key === "goal" || key === "wordgoal") {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) meta.goal = Math.round(n);
    }
  }
  return meta;
}

function stripFrontmatter(markdown: string) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

function upsertFrontmatter(markdown: string, patch: Partial<BookMeta>) {
  const meta = { ...parseBookMeta(markdown), ...patch };
  const clean = (value?: string) => (value ?? "").trim();
  const lines = ["---"];
  if (clean(meta.title)) lines.push(`title: "${clean(meta.title).replace(/"/g, '\"')}"`);
  if (clean(meta.author)) lines.push(`author: "${clean(meta.author).replace(/"/g, '\"')}"`);
  if (clean(meta.language)) lines.push(`language: ${clean(meta.language)}`);
  lines.push("---", "");
  return `${lines.join("\n")}${stripFrontmatter(markdown).replace(/^\n+/, "")}`;
}

function insertAtCursor(current: string, insert: string) {
  // fallback: append at end with spacing
  const base = current.replace(/\s*$/, "");
  return `${base}\n\n${insert}\n`;
}

function countText(markdown: string) {
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = text ? text.split(/\s+/).length : 0;
  const chars = markdown.replace(/\s/g, "").length;
  const readingMinutes = Math.max(1, Math.ceil(words / 220));
  const chapters = (markdown.match(/^#\s+.+$/gm) ?? []).length;
  return { words, chars, readingMinutes, chapters };
}

function buildToc(markdown: string) {
  const items = headingsOf(markdown).filter(h => h.level <= 3 && h.text.toLowerCase() !== "índice");
  if (!items.length) return "_No hay títulos para generar el índice._";
  return items.map(h => {
    const indent = "  ".repeat(Math.max(0, h.level - 1));
    return `${indent}- ${h.text}`;
  }).join("\n");
}

const BOOK_TEMPLATE = `---
title: "Título del libro"
author: "Nombre del autor"
language: es
---

# Título del libro

Nombre del autor

<div style="page-break-after: always"></div>

## Copyright

© ${new Date().getFullYear()} Nombre del autor. Todos los derechos reservados.

<div style="page-break-after: always"></div>

## Dedicatoria

_Escribe aquí tu dedicatoria._

<div style="page-break-after: always"></div>

## Índice

_El índice se genera a partir de los títulos del documento._

<div style="page-break-after: always"></div>

# Capítulo 1. Comienzo

Escribe aquí el primer capítulo.

## Escena 1

Texto...

<div style="page-break-after: always"></div>

# Capítulo 2. Desarrollo

Escribe aquí el segundo capítulo.

<div style="page-break-after: always"></div>

# Agradecimientos

Gracias a...

`;

/** The native MD/MDX viewer and the single surface for agent-driven document controls. */
export function DocView({
  content, format, viewer, title, instanceId, resource, comments = [], sources = [], audit,
  onContentChange, onViewerChange, onCommentsChange, className,
}: DocViewProps) {
  const [mode, setMode] = useState<"preview" | "edit">(viewer?.mode ?? "preview");
  const [editorMode, setEditorMode] = useState<"source" | "blocks">("source");
  const [draft, setDraft] = useState(content);
  const [exportBusy, setExportBusy] = useState<"pdf" | "docx" | "html" | null>(null);
  const [exportError, setExportError] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">(viewer?.theme ?? "light");
  const [zoom, setZoom] = useState(viewer?.zoom ?? 100);
  const [wrap, setWrap] = useState(viewer?.wrap ?? true);
  const [outlineOpen, setOutlineOpen] = useState(viewer?.outline ?? false);
  const [outlineTab, setOutlineTab] = useState<"outline" | "book">("outline");
  const [fullscreen, setFullscreen] = useState(viewer?.fullscreen ?? false);
  const [search, setSearch] = useState(viewer?.search ?? "");
  const [sidePanel, setSidePanel] = useState<"comments" | "sources" | null>(null);
  const [wordGoal, setWordGoal] = useState<number>(0);
  const [metaDraft, setMetaDraft] = useState<BookMeta>({});
  const contentRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const reactId = useId();
  const [pageFormat, setPageFormat] = useState<PageFormat>(PAGE_FORMATS[DEFAULT_PAGE_FORMAT]);
  const [formatPickerOpen, setFormatPickerOpen] = useState(false);
  const [notice, setNotice] = useState("");

  /** Identity: one product name, one stable name per open editor instance. */
  const tabId = instanceId ?? `doc:${reactId}`;
  const stableInstanceId = useMemo(() => editorInstanceId(tabId), [tabId]);
  const documentTitle = title ?? "Documento sin título";
  const instanceName = useMemo(() => editorInstanceName(documentTitle, tabId), [documentTitle, tabId]);
  const reference = useMemo(() => buildTabReference({
    kind: "artifact", tabId, label: documentTitle, ...(resource ? { resource } : {}),
  }), [tabId, documentTitle, resource]);

  useEffect(() => { if (viewer?.mode) setMode(viewer.mode); }, [viewer?.mode]);
  useEffect(() => { if (viewer?.theme) setTheme(viewer.theme); }, [viewer?.theme]);
  useEffect(() => { if (viewer?.zoom !== undefined) setZoom(viewer.zoom); }, [viewer?.zoom]);
  useEffect(() => { if (viewer?.wrap !== undefined) setWrap(viewer.wrap); }, [viewer?.wrap]);
  useEffect(() => { if (viewer?.outline !== undefined) setOutlineOpen(viewer.outline); }, [viewer?.outline]);
  useEffect(() => { if (viewer?.fullscreen !== undefined) setFullscreen(viewer.fullscreen); }, [viewer?.fullscreen]);
  useEffect(() => { setSearch(viewer?.search ?? ""); }, [viewer?.search]);
  useEffect(() => { if (content !== draft && mode === "preview") setDraft(content); }, [content, mode, draft]);

  const isMdx = (format ?? viewer?.format) === "mdx";
  const rawMarkdown = useMemo(() => isMdx ? mdxToMarkdown(content) : content, [content, isMdx]);
  const interpreted = useMemo(() => isMdx ? interpretMdx(draft) : null, [draft, isMdx]);
  const interpretedHasDiagrams = useMemo(() => interpreted?.blocks.some(block => block.type === "diagram") ?? false, [interpreted]);
  const counts = useMemo(() => diagramCounts(interpreted?.blocks ?? []), [interpreted]);
  const bookMeta = useMemo(() => parseBookMeta(rawMarkdown), [rawMarkdown]);
  const markdown = useMemo(() => stripFrontmatter(rawMarkdown), [rawMarkdown]);
  // El índice se arma SÓLO con prosa: los diagramas, componentes, directivas y
  // saltos de página se convierten en código cercado (o se omiten) para que
  // jamás produzcan entradas en el índice ni en la tabla de contenidos.
  const outlineMarkdown = useMemo(
    () => isMdx && interpreted ? blocksToOutlineMarkdown(interpreted.blocks) : markdown,
    [isMdx, interpreted, markdown],
  );

  useEffect(() => { setMetaDraft(bookMeta); }, [bookMeta.title, bookMeta.author, bookMeta.language]);
  // Los números de línea se miden sobre el texto real; el conjunto permitido
  // sale del outline (sólo prosa), así ningún título de un diagrama se cuela.
  const allowedHeadings = useMemo(
    () => new Set(headingsOf(outlineMarkdown).map(heading => heading.text)),
    [outlineMarkdown],
  );
  const headings = useMemo(
    () => headingsOf(markdown).filter(heading => allowedHeadings.has(heading.text)),
    [markdown, allowedHeadings],
  );
  const stats = useMemo(() => countText(outlineMarkdown), [outlineMarkdown]);
  const matchCount = useMemo(() => {
    if (!search.trim()) return 0;
    const needle = search.trim().toLocaleLowerCase();
    return markdown.split(/\r?\n/).filter(line => line.toLocaleLowerCase().includes(needle)).length;
  }, [markdown, search]);

  const scrollTo = useCallback((needle: string) => {
    const lower = needle.toLocaleLowerCase();
    const target = Array.from(contentRef.current?.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6") ?? [])
      .find(heading => heading.textContent?.trim().toLocaleLowerCase().includes(lower));
    if (target) { target.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const ta = textareaRef.current;
    if (!ta) return;
    const source = ta.value;
    const lines = source.split(/\r?\n/);
    let pos = 0;
    for (const line of lines) {
      if (line.toLocaleLowerCase().includes(lower)) {
        ta.focus();
        ta.setSelectionRange(pos, pos + line.length);
        const lineIndex = source.slice(0, pos).split(/\r?\n/).length - 1;
        const lineHeight = 24;
        ta.scrollTop = Math.max(0, lineIndex * lineHeight - 80);
        return;
      }
      pos += line.length + 1;
    }
  }, []);

  useEffect(() => {
    if (!viewer?.scrollTo) return;
    const timer = setTimeout(() => scrollTo(viewer.scrollTo ?? ""), 80);
    return () => clearTimeout(timer);
  }, [viewer?.scrollTo, scrollTo]);

  const update = (patch: ViewerState) => onViewerChange?.(patch);
  const pendingComments = comments.filter(comment => !comment.resolved).length;
  const citationLabel = audit ? `${audit.valid}/${audit.total} citas` : "Sin citas";
  const progress = wordGoal > 0 ? Math.min(100, Math.round((stats.words / wordGoal) * 100)) : 0;

  const applyContent = (next: string, opts?: { edit?: boolean }) => {
    setDraft(next);
    onContentChange?.(next);
    if (opts?.edit) { setMode("edit"); update({ mode: "edit" }); }
  };

  /** Source for the generated table of contents: prose only, never diagrams. */
  const tocSource = (source: string) => isMdx ? blocksToOutlineMarkdown(interpretMdx(source).blocks) : source;

  const insertSnippet = (snippet: string) => {
    const ta = textareaRef.current;
    const source = draft || content;
    if (ta && mode === "edit") {
      const start = ta.selectionStart ?? source.length;
      const end = ta.selectionEnd ?? source.length;
      const next = `${source.slice(0, start)}${snippet}${source.slice(end)}`;
      applyContent(next, { edit: true });
      requestAnimationFrame(() => {
        ta.focus();
        const pos = start + snippet.length;
        ta.setSelectionRange(pos, pos);
      });
      return;
    }
    applyContent(insertAtCursor(source, snippet.trim()), { edit: true });
  };

  const resetView = () => {
    setTheme("light"); setZoom(100); setWrap(true); setOutlineOpen(false); setMode("preview"); setFullscreen(false); setSearch("");
    update({ theme: "light", zoom: 100, wrap: true, outline: false, mode: "preview", fullscreen: false, search: "" });
  };

  const setComment = (commentId: string, patch: Partial<DocComment>) => {
    onCommentsChange?.(comments.map(comment => comment.id === commentId ? { ...comment, ...patch, updatedAt: Date.now() } : comment));
  };

  const runExport = async (kind: "pdf" | "docx" | "html") => {
    setExportBusy(kind);
    setExportError("");
    try {
      const module = await import("./mdx/mdx-export");
      const document = interpretMdx(draft || content);
      const name = title ?? bookMeta.title ?? "Documento";
      if (kind === "pdf") await module.exportMdxPdf(document, name);
      else if (kind === "docx") await module.exportMdxDocx(document, name);
      else module.downloadMdxHtml(document, name);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "No se pudo exportar el documento.");
    } finally {
      setExportBusy(null);
    }
  };

  const generateToc = useCallback(() => {
    const source = draft || content;
    const tocBody = `## Índice\n\n${buildToc(tocSource(source))}\n\n`;
    const replaced = source.replace(/## Índice\n[\s\S]*?(?=\n## |\n# |$)/, tocBody);
    if (replaced !== source) return replaced;
    const fm = source.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
    return fm ? `${fm[0]}${tocBody}${source.slice(fm[0].length)}` : `${tocBody}${source}`;
  }, [draft, content, isMdx]);

  /** One dispatcher for every named tool: palette, agent event and future
   *  context menus all land here. Insert tools are pure content transforms. */
  const runTool = useCallback((toolId: string) => {
    const tool = findEditorTool(toolId);
    if (!tool) { setNotice(`Herramienta desconocida: ${toolId}`); return; }

    if (isInsertTool(tool)) {
      const ta = textareaRef.current;
      const source = draft || content;
      const start = ta && mode === "edit" ? ta.selectionStart ?? source.length : source.length;
      const end = ta && mode === "edit" ? ta.selectionEnd ?? source.length : source.length;
      const result = applyEditorTool(source, toolId, start, end);
      if (result) {
        applyContent(result.content, { edit: true });
        requestAnimationFrame(() => {
          const active = textareaRef.current;
          active?.focus();
          active?.setSelectionRange(result.caret, result.caret);
        });
        setNotice(`${tool.name} aplicada`);
      }
      return;
    }

    switch (toolId) {
      case "toc": applyContent(generateToc(), { edit: true }); setNotice("Índice regenerado"); break;
      case "copy-reference":
        void navigator.clipboard?.writeText(formatTabReference(reference))?.then(() => setNotice("Referencia copiada · pegala en el chat"))?.catch(() => setNotice("No se pudo copiar la referencia"));
        break;
      case "export-pdf": void runExport("pdf"); break;
      case "export-docx": void runExport("docx"); break;
      case "export-html": void runExport("html"); break;
      case "view-preview": setMode("preview"); update({ mode: "preview" }); break;
      case "view-source": setMode("edit"); setEditorMode("source"); update({ mode: "edit" }); break;
      case "view-blocks": setMode("edit"); setEditorMode("blocks"); update({ mode: "edit" }); break;
      case "page-format": setFormatPickerOpen(true); break;
      case "theme": {
        const next = theme === "dark" ? "light" : "dark";
        setTheme(next); update({ theme: next });
        break;
      }
      case "outline": setOutlineTab("outline"); setOutlineOpen(true); update({ outline: true }); break;
      default: setNotice(`${tool.name} requiere la vista del documento`);
    }
  }, [draft, content, mode, theme, reference, generateToc]);

  useEffect(() => {
    const unregister = registerEditorInstance({
      instanceId: stableInstanceId, instanceName, editor: EDITOR_NAME,
      title: documentTitle, tabId, reference,
    });
    const stopBridge = startEditorInstanceBridge();
    return () => { unregister(); stopBridge(); };
  }, [stableInstanceId, instanceName, documentTitle, tabId, reference]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onTool = (event: Event) => {
      const detail: unknown = Reflect.get(event, "detail");
      if (!detail || typeof detail !== "object") return;
      const pick = (key: string): string | undefined => {
        const value: unknown = Reflect.get(detail, key);
        return typeof value === "string" ? value : undefined;
      };
      const toolId = pick("toolId");
      if (!toolId) return;
      const target = pick("instanceId");
      const targetTab = pick("tabId");
      if (target && target !== stableInstanceId) return;
      if (targetTab && targetTab !== tabId) return;
      runTool(toolId);
    };
    window.addEventListener(EDITOR_TOOL_EVENT, onTool);
    return () => window.removeEventListener(EDITOR_TOOL_EVENT, onTool);
  }, [runTool, stableInstanceId, tabId]);

  const renderMdxBlock = (block: MdxBlock, index: number) => {
    if (block.type === "diagram") {
      return <Suspense key={`diagram-${index}`} fallback={<div className="my-4 rounded border border-border p-4 text-xs text-muted-foreground" role="status">Cargando diagrama…</div>}>
        <MdxDiagramView block={block} />
      </Suspense>;
    }
    if (block.type === "pageBreak") {
      return <div key={`break-${index}`} className="my-8 border-t border-dashed border-border pt-2 text-center text-xs text-muted-foreground" aria-label="Salto de página">Salto de página</div>;
    }
    if (block.type === "markdown") {
      return <MarkdownBlock key={`text-${index}`} text={block.source} highlightQuery={search.trim() || undefined} />;
    }
    // Unknown JSX and directives keep the existing safe degradation: their
    // text survives, but no component or expression is ever executed.
    return <MarkdownBlock key={`text-${index}`} text={mdxToMarkdown(block.source)} highlightQuery={search.trim() || undefined} />;
  };

  return (
    <section
      data-testid="doc-viewer"
      data-doc-format={isMdx ? "mdx" : "md"}
      data-doc-fullscreen={fullscreen ? "true" : "false"}
      data-editor-name={EDITOR_NAME}
      data-editor-instance-id={stableInstanceId}
      data-editor-instance-name={instanceName}
      data-editor-tab-id={tabId}
      className={cn("relative flex h-full min-h-0 flex-col", fullscreen && "fixed inset-0 z-50 bg-background", className)}
      aria-label={title ? `Visor de ${title}` : "Visor de documento"}
    >
      <header className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/20 px-2 py-1.5">
        <span className="mr-1 hidden shrink-0 items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground lg:flex" title={instanceName} data-testid="editor-instance-badge">
          {EDITOR_NAME}<span className="text-muted-foreground">· #{stableInstanceId}</span>
        </span>
        <div role="group" aria-label="Modo del documento" className="flex items-center rounded-md border border-border p-0.5">
          <Button type="button" size="sm" variant={mode === "preview" ? "secondary" : "ghost"} className="h-7 px-2" aria-pressed={mode === "preview"} aria-label="Vista previa" onClick={() => { setMode("preview"); update({ mode: "preview" }); }}><Eye className="size-3.5" />Vista previa</Button>
          <Button type="button" size="sm" variant={mode === "edit" && editorMode === "source" ? "secondary" : "ghost"} className="h-7 px-2" aria-pressed={mode === "edit" && editorMode === "source"} aria-label="Editar documento" onClick={() => { setMode("edit"); setEditorMode("source"); update({ mode: "edit" }); }}><Pencil className="size-3.5" />Editar</Button>
          <Button type="button" size="sm" variant={mode === "edit" && editorMode === "blocks" ? "secondary" : "ghost"} className="h-7 px-2" aria-pressed={mode === "edit" && editorMode === "blocks"} aria-label="Editar en bloques" title="Editor de bloques (MDX + BlockNote)" onClick={() => { setMode("edit"); setEditorMode("blocks"); update({ mode: "edit" }); }}><Blocks className="size-3.5" />Bloques</Button>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Exportar documento" disabled={exportBusy !== null} />}>
            <Download className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => void runExport("pdf")}>PDF (maestro de impresión)</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void runExport("docx")}>Word (.docx)</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void runExport("html")}>HTML de impresión (.html)</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <EditorToolPalette onTool={runTool} instanceName={instanceName} />
        <Button variant="ghost" size="icon-sm" aria-label="Copiar referencia del editor" title="Copiar referencia para el chat" onClick={() => runTool("copy-reference")}><Link2 className="size-4" /></Button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button variant="ghost" size="icon-sm" aria-label="Alejar" title="Alejar" onClick={() => { const next = Math.max(50, zoom - 10); setZoom(next); update({ zoom: next }); }}><ZoomOut className="size-4" /></Button>
        <button type="button" className="min-w-10 rounded px-1 text-xs tabular-nums text-muted-foreground hover:bg-muted" aria-label="Restablecer zoom" onClick={() => { setZoom(100); update({ zoom: 100 }); }}>{zoom}%</button>
        <Button variant="ghost" size="icon-sm" aria-label="Acercar" title="Acercar" onClick={() => { const next = Math.min(200, zoom + 10); setZoom(next); update({ zoom: next }); }}><ZoomIn className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={wrap} aria-label="Ajustar líneas" title="Ajustar líneas" onClick={() => { setWrap(!wrap); update({ wrap: !wrap }); }}><WrapText className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={theme === "dark"} aria-label={theme === "dark" ? "Tema claro" : "Tema oscuro"} title="Tema" onClick={() => { const next = theme === "dark" ? "light" : "dark"; setTheme(next); update({ theme: next }); }}>{theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}</Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={outlineOpen && outlineTab === "outline"} aria-label="Índice de títulos" title="Índice" onClick={() => {
          if (outlineOpen && outlineTab === "outline") { setOutlineOpen(false); update({ outline: false }); return; }
          setOutlineTab("outline"); setOutlineOpen(true); update({ outline: true });
        }}><ListTree className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={sidePanel === "comments"} aria-label={`Comentarios (${pendingComments})`} title="Comentarios" onClick={() => setSidePanel(sidePanel === "comments" ? null : "comments")}><MessageSquare className="size-4" />{pendingComments ? <span className="text-xs tabular-nums">{pendingComments}</span> : null}</Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={sidePanel === "sources"} aria-label={citationLabel} title="Fuentes y citas" onClick={() => setSidePanel(sidePanel === "sources" ? null : "sources")}><Link2 className="size-4" /><span className="text-xs tabular-nums">{audit ? `${audit.valid}/${audit.total}` : "0"}</span></Button>
        <form className="relative mx-1 min-w-24 flex-1" onSubmit={event => { event.preventDefault(); update({ search }); if (matchCount) scrollTo(search.trim()); }}>
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar en el documento" placeholder="Buscar…" className="h-7 pl-7 text-xs" value={search} onChange={event => setSearch(event.currentTarget.value)} onBlur={() => update({ search })} />
          {search ? <span className="absolute top-1/2 right-2 text-xs tabular-nums text-muted-foreground">{matchCount}</span> : null}
        </form>
        <Button variant={outlineOpen && outlineTab === "book" ? "secondary" : "ghost"} size="sm" className="h-7 px-2 gap-1.5" aria-pressed={outlineOpen && outlineTab === "book"} aria-label="Herramientas de libro" title="Herramientas de libro" onClick={() => {
          if (outlineOpen && outlineTab === "book") { setOutlineOpen(false); update({ outline: false }); return; }
          setOutlineTab("book"); setOutlineOpen(true); update({ outline: true });
        }}><BookOpen className="size-3.5" /><span className="hidden sm:inline">Libro</span></Button>
        <Button variant="ghost" size="sm" className="h-7 px-2 gap-1.5" aria-label="Generar índice desde títulos" title="Generar índice (TOC)" onClick={() => {
          const source = draft || content;
          const tocBody = `## Índice\n\n${buildToc(tocSource(source))}\n\n`;
          const replaced = source.replace(/## Índice\n[\s\S]*?(?=\n## |\n# |$)/, tocBody);
          let finalText = replaced;
          if (replaced === source) {
            const fm = source.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
            if (fm) finalText = `${fm[0]}${tocBody}${source.slice(fm[0].length)}`;
            else finalText = `${tocBody}${source}`;
          }
          applyContent(finalText, { edit: true });
        }}><ListOrdered className="size-3.5" /><span className="hidden sm:inline">TOC</span></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Restablecer vista" title="Restablecer vista" onClick={resetView}><RotateCcw className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Copiar documento" title="Copiar" onClick={() => void navigator.clipboard?.writeText(content)}><Copy className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Imprimir o guardar PDF" title="Imprimir / PDF" onClick={() => window.print()}><Printer className="size-4" /></Button>
        <Button variant="ghost" size="icon-sm" aria-pressed={fullscreen} aria-label={fullscreen ? "Salir de pantalla completa" : "Pantalla completa"} title="Pantalla completa" onClick={() => { setFullscreen(!fullscreen); update({ fullscreen: !fullscreen }); }}>{fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</Button>
      </header>
      {exportError ? <div role="alert" className="border-b border-border bg-muted/30 px-3 py-2 text-xs text-destructive">{exportError}</div> : null}
      {exportBusy ? <div role="status" className="border-b border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">Preparando {exportBusy.toUpperCase()}…</div> : null}
      {notice ? <div role="status" className="border-b border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid="editor-notice">{notice}</div> : null}
      <div className="flex min-h-0 flex-1">
        {outlineOpen ? (
          <nav data-testid="doc-outline" aria-label="Panel del documento" className="w-72 shrink-0 overflow-auto border-r border-border bg-muted/20 px-2 py-3">
            <div className="mb-3 px-2">
              <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
                <button type="button" className={cn("flex-1 rounded px-2 py-1 text-[11px] font-medium", outlineTab === "outline" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")} onClick={() => setOutlineTab("outline")}>Índice</button>
                <button type="button" className={cn("flex-1 rounded px-2 py-1 text-[11px] font-medium", outlineTab === "book" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")} onClick={() => setOutlineTab("book")}>Libro</button>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{stats.words} palabras · ~{stats.readingMinutes} min · {stats.chapters} capítulos</p>
              {wordGoal > 0 ? <div className="mt-2"><div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>Meta {wordGoal}</span><span>{progress}%</span></div><div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${progress}%` }} /></div></div> : null}
            </div>

            {outlineTab === "outline" ? (
              headings.length ? <div className="grid gap-0.5">{headings.map((heading, index) => (
                <button key={`${heading.text}-${index}`} type="button" className="block w-full rounded px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground" style={{ paddingLeft: `${8 + (heading.level - 1) * 12}px` }} onClick={() => scrollTo(heading.text)} title={`Línea ${heading.line}`}>
                  <span className="mr-1 text-xs text-muted-foreground">{heading.line}</span>{heading.text}
                </button>
              ))}</div> : <p className="px-2 text-xs text-muted-foreground">Sin títulos. Usa # para capítulos y ## para secciones.</p>
            ) : (
              <div className="grid gap-3 px-1 text-xs">
                <div className="grid gap-2">
                  <p className="font-medium text-foreground">Metadatos</p>
                  <label className="grid gap-1"><span className="text-muted-foreground">Título</span><Input value={metaDraft.title ?? ""} placeholder="Título del libro" onChange={(e) => setMetaDraft({ ...metaDraft, title: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { title: metaDraft.title ?? "" }))} /></label>
                  <label className="grid gap-1"><span className="text-muted-foreground">Autor</span><Input value={metaDraft.author ?? ""} placeholder="Nombre del autor" onChange={(e) => setMetaDraft({ ...metaDraft, author: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { author: metaDraft.author ?? "" }))} /></label>
                  <label className="grid gap-1"><span className="text-muted-foreground">Idioma</span><Input value={metaDraft.language ?? ""} placeholder="es" onChange={(e) => setMetaDraft({ ...metaDraft, language: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { language: metaDraft.language ?? "" }))} /></label>
                  <p className="text-[11px] text-muted-foreground">Se guardan en el front matter (YAML).</p>
                </div>
                <div className="grid gap-2 border-t border-border pt-3">
                  <p className="font-medium text-foreground">Estructura</p>
                  <Button variant="outline" size="sm" className="justify-start" onClick={() => { if ((draft || content).trim() && !window.confirm("Reemplazar el contenido actual por una plantilla de libro?")) return; applyContent(BOOK_TEMPLATE, { edit: true }); }}><BookOpen className="size-3.5 mr-2" />Plantilla de libro</Button>
                  <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet("# Nuevo capítulo\n\nEscribe aquí...")}><FilePlus2 className="size-3.5 mr-2" />Nuevo capítulo</Button>
                  <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet("## Nueva sección\n\nTexto...")}><FilePlus2 className="size-3.5 mr-2" />Nueva sección</Button>
                  <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet('<div style="page-break-after: always"></div>')}><FilePlus2 className="size-3.5 mr-2" />Salto de página</Button>
                  <Button variant="outline" size="sm" className="justify-start" onClick={() => { const source = draft || content; const tocBody = `## Índice\n\n${buildToc(tocSource(source))}\n\n`; const replaced = source.replace(/## Índice\n[\s\S]*?(?=\n## |\n# |$)/, tocBody); let finalText = replaced; if (replaced === source) { const fm = source.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/); finalText = fm ? `${fm[0]}${tocBody}${source.slice(fm[0].length)}` : `${tocBody}${source}`; } applyContent(finalText, { edit: true }); }}><ListOrdered className="size-3.5 mr-2" />Generar/actualizar TOC</Button>
                </div>
                <div className="grid gap-2 border-t border-border pt-3">
                  <p className="font-medium text-foreground">Meta de escritura</p>
                  <label className="grid gap-1"><span className="text-muted-foreground">Objetivo (palabras)</span><Input type="number" min={0} value={wordGoal || ""} placeholder="Ej. 20000" onChange={(e) => setWordGoal(Math.max(0, Number(e.currentTarget.value || 0)))} /></label>
                  <p className="text-muted-foreground">{stats.words} / {wordGoal || "—"} palabras {wordGoal ? `(${progress}%)` : ""}</p>
                  {wordGoal ? <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary" style={{ width: `${progress}%` }} /></div> : null}
                </div>
              </div>
            )}
          </nav>
        ) : null}
        <div
          ref={contentRef}
          data-testid="doc-content"
          data-doc-theme={theme}
          className={cn("doc-view-content min-w-0 flex-1 overflow-auto", wrap ? "[&_pre]:whitespace-pre-wrap" : "[&_pre]:whitespace-pre")}
          style={{ zoom: zoom / 100, backgroundColor: "var(--background)", color: "var(--foreground)" }}
        >
          {mode === "edit" && editorMode === "blocks" ? (
            <Suspense fallback={<div className="p-6 text-sm text-muted-foreground" role="status">Cargando editor de bloques…</div>}>
              <div className="h-full overflow-auto p-4">
                <MdxBlockEditor content={draft} theme={theme} onContentChange={next => applyContent(next)} />
              </div>
            </Suspense>
          ) : mode === "edit" ? (
            <div className="flex h-full min-h-0 flex-col">
              {(bookMeta.title || bookMeta.author) ? (
                <div className="border-b border-border bg-muted/10 px-4 py-2 text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">{bookMeta.title || "Libro sin título"}</span>
                  {bookMeta.author ? <span> · {bookMeta.author}</span> : null}
                  <span> · {stats.words} palabras</span>
                </div>
              ) : null}
              <textarea
                ref={textareaRef}
                aria-label="Contenido del documento"
                className="min-h-[24rem] w-full flex-1 resize-none bg-transparent p-6 font-mono text-sm outline-none"
                value={draft}
                onChange={event => { setDraft(event.currentTarget.value); onContentChange?.(event.currentTarget.value); }}
                spellCheck
              />
            </div>
          ) : (
            <div className="mx-auto max-w-[80ch] px-6 py-10">
              {isMdx ? (
                <p className="mb-4 rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  MDX interpretado de forma nativa: {interpreted?.blocks.filter(block => block.type === "diagram").length ?? 0} diagramas
                  {" "}(Mermaid {counts.mermaid}, D2 {counts.d2}, React Flow {counts.flow}, pizarra {counts.excalidraw}).
                  {" "}Los componentes reconocidos se dibujan; el resto se conserva sin ejecutar. Exporta a PDF o DOCX desde el menú de la barra.
                </p>
              ) : null}
              {(bookMeta.title || bookMeta.author) ? (
                <div className="mb-6 rounded-md border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
                  {bookMeta.title ? <p className="font-medium text-foreground">{bookMeta.title}</p> : null}
                  {bookMeta.author ? <p className="mt-1">Autor: {bookMeta.author}</p> : null}
                  {bookMeta.language ? <p className="mt-1">Idioma: {bookMeta.language}</p> : null}
                </div>
              ) : null}
              {isMdx && interpretedHasDiagrams && interpreted ? (
                <div data-testid="mdx-interpreted-content" className="grid gap-2">{interpreted.blocks.map((block, index) => renderMdxBlock(block, index))}</div>
              ) : !markdown.trim() ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/10 px-6 py-10 text-center">
                  <p className="text-base font-medium text-foreground">Empezá tu libro</p>
                  <p className="mt-2 text-sm text-muted-foreground">Usa una plantilla con portada, capítulos e índice, o empieza desde un capítulo en blanco.</p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <Button size="sm" onClick={() => { applyContent(BOOK_TEMPLATE, { edit: true }); setOutlineOpen(true); update({ outline: true }); }}>Usar plantilla de libro</Button>
                    <Button size="sm" variant="outline" onClick={() => applyContent("# Capítulo 1\n\n", { edit: true })}>Nuevo capítulo</Button>
                  </div>
                </div>
              ) : <MarkdownBlock text={markdown} highlightQuery={search.trim() || undefined} />}
              <div className="mt-10 border-t border-border pt-3">
                <p className="text-[11px] text-muted-foreground">{stats.words} palabras · ~{stats.readingMinutes} min de lectura · {stats.chapters} capítulos · {headings.length} títulos</p>
                {wordGoal > 0 ? (
                  <div className="mt-2">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground"><span>Meta: {wordGoal} palabras</span><span>{progress}%</span></div>
                    <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-primary transition-[width]" style={{ width: `${progress}%` }} /></div>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
        {sidePanel ? (
          <aside className="flex w-72 shrink-0 flex-col border-l border-border bg-background" aria-label={sidePanel === "comments" ? "Comentarios del documento" : sidePanel === "sources" ? "Fuentes y citas" : "Herramientas de libro"}>
            <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
              <h3 className="min-w-0 flex-1 truncate text-xs font-medium">{sidePanel === "comments" ? "Comentarios" : sidePanel === "sources" ? "Fuentes y citas" : "Libro"}</h3>
              <Button variant="ghost" size="icon-sm" aria-label="Cerrar panel" onClick={() => setSidePanel(null)}><PanelRightClose className="size-4" /></Button>
            </header>
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {sidePanel === "comments" ? (
                comments.length ? <div className="grid gap-3">{comments.map(comment => (
                  <article key={comment.id} className={cn("border-l-2 pl-3", comment.resolved ? "border-border opacity-60" : "border-primary")}>
                    <button type="button" className="block w-full text-left text-xs font-medium" onClick={() => { setSearch(comment.quote); update({ search: comment.quote, mode: "preview" }); setSidePanel(null); }}>{comment.quote}</button>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{comment.text}</p>
                    <div className="mt-2 flex items-center gap-1">
                      <span className="mr-auto text-xs text-muted-foreground">{comment.author === "agent" ? "Agente" : "Usuario"}</span>
                      {onCommentsChange ? <>
                        <Button variant="ghost" size="icon-sm" aria-label={comment.resolved ? "Reabrir comentario" : "Resolver comentario"} onClick={() => setComment(comment.id, { resolved: !comment.resolved })}><Check className="size-3.5" /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Eliminar comentario" onClick={() => onCommentsChange(comments.filter(entry => entry.id !== comment.id))}><Trash2 className="size-3.5" /></Button>
                      </> : null}
                    </div>
                  </article>
                ))}</div> : <p className="text-xs text-muted-foreground">Sin comentarios. El agente puede anclarlos a una cita o bloque del documento.</p>
              ) : sidePanel === "sources" ? (
                <div className="grid gap-3">
                  <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Auditoría</span><span className="tabular-nums">{audit ? `${audit.valid}/${audit.total} válidas` : "Sin auditoría"}</span></div>
                  {audit?.invalid.length ? <div role="alert" className="text-xs text-destructive">{audit.invalid.length} cita(s) sin resolver.</div> : null}
                  {sources.length ? sources.map((source, index) => (
                    <div key={`${source.kind}-${source.id}-${index}`} className="border-b border-border pb-2 text-xs">
                      <p className="font-medium">{source.label}</p>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">{source.kind} · {source.id}</p>
                    </div>
                  )) : <p className="text-xs text-muted-foreground">El documento no tiene fuentes asociadas.</p>}
                </div>
              ) : (
                <div className="grid gap-4 text-xs">
                  <div className="grid gap-2">
                    <p className="font-medium text-foreground">Metadatos</p>
                    <label className="grid gap-1"><span className="text-muted-foreground">Título</span><Input value={metaDraft.title ?? ""} placeholder="Título del libro" onChange={(e) => setMetaDraft({ ...metaDraft, title: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { title: metaDraft.title ?? "" }))} /></label>
                    <label className="grid gap-1"><span className="text-muted-foreground">Autor</span><Input value={metaDraft.author ?? ""} placeholder="Nombre del autor" onChange={(e) => setMetaDraft({ ...metaDraft, author: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { author: metaDraft.author ?? "" }))} /></label>
                    <label className="grid gap-1"><span className="text-muted-foreground">Idioma</span><Input value={metaDraft.language ?? ""} placeholder="es" onChange={(e) => setMetaDraft({ ...metaDraft, language: e.currentTarget.value })} onBlur={() => applyContent(upsertFrontmatter(draft || content, { language: metaDraft.language ?? "" }))} /></label>
                    <p className="text-[11px] text-muted-foreground">Se guardan al salir del campo (front matter YAML).</p>
                  </div>
                  <div className="grid gap-2 border-t border-border pt-3">
                    <p className="font-medium text-foreground">Estructura</p>
                    <Button variant="outline" size="sm" className="justify-start" onClick={() => { if ((draft || content).trim() && !window.confirm("Reemplazar el contenido actual por una plantilla de libro?")) return; applyContent(BOOK_TEMPLATE, { edit: true }); }}><BookOpen className="size-3.5 mr-2" />Insertar plantilla de libro</Button>
                    <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet("# Nuevo capítulo\n\nEscribe aquí...")}><FilePlus2 className="size-3.5 mr-2" />Nuevo capítulo</Button>
                    <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet("## Nueva sección\n\nTexto...")}><FilePlus2 className="size-3.5 mr-2" />Nueva sección</Button>
                    <Button variant="outline" size="sm" className="justify-start" onClick={() => insertSnippet('<div style="page-break-after: always"></div>')}><FilePlus2 className="size-3.5 mr-2" />Salto de página</Button>
                  </div>
                  <div className="grid gap-2 border-t border-border pt-3">
                    <p className="font-medium text-foreground">Meta de palabras</p>
                    <label className="grid gap-1"><span className="text-muted-foreground">Objetivo (palabras)</span><Input type="number" min={0} value={wordGoal || ""} placeholder="Ej. 20000" onChange={(e) => setWordGoal(Math.max(0, Number(e.currentTarget.value || 0)))} /></label>
                    <p className="text-muted-foreground">{stats.words} / {wordGoal || "—"} palabras {wordGoal ? `(${progress}%)` : ""}</p>
                    {wordGoal ? <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${progress}%` }} /></div> : null}
                  </div>
                </div>
              )}
            </div>
          </aside>
        ) : null}
      </div>
      <SheetIndicator
        contentRef={contentRef}
        zoom={zoom}
        revision={`${mode}:${editorMode}:${isMdx}:${pageFormat.id}:${draft.length}`}
        format={pageFormat}
        onFormatChange={setPageFormat}
        open={formatPickerOpen}
        onOpenChange={setFormatPickerOpen}
      />
    </section>
  );
}

/** Kept as a named alias for callers that prefer the longer name. */
export const DocViewer = DocView;
