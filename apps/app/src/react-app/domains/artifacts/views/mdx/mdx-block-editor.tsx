/** @jsxImportSource react */
/** BlockNote + Mantine block editor for MDX documents.
 *
 * Prose becomes real editable blocks; MDX diagrams, components, directives and
 * page breaks become opaque custom blocks that keep their exact source. Editing
 * text never destroys a diagram on the way back to MDX. Loaded lazily by
 * `DocView` so the heavy editor bundle only loads when the person opens it.
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { MantineProvider } from "@mantine/core";
import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";
import { es } from "@blocknote/core/locales";
import type { DiagramKind, MdxBlock } from "./mdx-blocks";
import { createReactBlockSpec, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { Badge } from "@/components/ui/badge";
import { interpretMdx } from "./mdx-blocks";
import { editorBlocksToMdx, inlineToMarkdown, mdxToEditorBlocks, parseInline, type EditorBlock, type InlineRun } from "./mdx-editor-blocks";
import { diagramToSvg } from "./mdx-graph";
import "@blocknote/mantine/style.css";
import "@mantine/core/styles.layer.css";

const diagramConfig = {
  type: "mdxDiagram",
  propSchema: { source: { default: "" }, kind: { default: "mermaid" }, label: { default: "Diagrama" } },
  content: "none",
} as const;

const opaqueConfig = {
  type: "mdxOpaque",
  propSchema: { source: { default: "" }, label: { default: "Bloque MDX" } },
  content: "none",
} as const;

const pageBreakConfig = {
  type: "mdxPageBreak",
  propSchema: { source: { default: "" } },
  content: "none",
} as const;

const DIAGRAM_KINDS: readonly DiagramKind[] = ["mermaid", "d2", "flow", "excalidraw"];

function toDiagramKind(value: string): DiagramKind {
  for (const kind of DIAGRAM_KINDS) if (kind === value) return kind;
  return "mermaid";
}

function diagramRender({ block }: { block: { props: { source: string; kind: string; label: string } } }) {
  const source = block.props.source;
  const label = block.props.label;
  const fake: Extract<MdxBlock, { type: "diagram" }> = { type: "diagram", kind: toDiagramKind(block.props.kind), source, code: "", caption: label };
  let svg = "";
  try { svg = diagramToSvg(fake); } catch { svg = ""; }
  return (
    <div contentEditable={false} className="my-3 rounded-md border border-border bg-background p-3" data-testid="blocknote-diagram">
      <div className="mb-2 flex items-center gap-2">
        <Badge variant="outline">{label}</Badge>
        <span className="text-xs text-muted-foreground">Bloque MDX: se conserva tal cual al guardar.</span>
      </div>
      {svg ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={label} className="mx-auto max-h-64 max-w-full" /> : null}
    </div>
  );
}

function opaqueRender({ block }: { block: { props: { source: string; label: string } } }) {
  return (
    <div contentEditable={false} className="my-3 rounded-md border border-dashed border-border bg-muted/20 p-3" data-testid="blocknote-opaque">
      <Badge variant="outline">{block.props.label}</Badge>
      <pre className="mt-2 overflow-auto text-xs"><code>{block.props.source}</code></pre>
    </div>
  );
}

function pageBreakRender({ block }: { block: { props: { source: string } } }) {
  return (
    <div contentEditable={false} className="my-3 flex items-center gap-2 border-t border-dashed border-border pt-2" data-testid="blocknote-page-break">
      <Badge variant="outline">Salto de página</Badge>
      <span className="text-xs text-muted-foreground">{block.props.source}</span>
    </div>
  );
}

const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    mdxDiagram: createReactBlockSpec(diagramConfig, { render: diagramRender })(),
    mdxOpaque: createReactBlockSpec(opaqueConfig, { render: opaqueRender })(),
    mdxPageBreak: createReactBlockSpec(pageBreakConfig, { render: pageBreakRender })(),
  },
});

type Block = typeof schema.PartialBlock;

function styledText(runs: readonly InlineRun[]) {
  return runs.map(run => ({
    type: "text" as const,
    text: run.text,
    styles: {
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.strike ? { strike: true } : {}),
      ...(run.code ? { code: true } : {}),
    },
  }));
}

function toPartialBlock(block: EditorBlock): Block {
  switch (block.type) {
    case "paragraph": return { type: "paragraph", content: styledText(block.content) };
    case "heading": return { type: "heading", props: { level: block.level }, content: styledText(block.content) };
    case "bulletListItem": return { type: "bulletListItem", content: styledText(block.content) };
    case "numberedListItem": return { type: "numberedListItem", content: styledText(block.content) };
    case "quote": return { type: "quote", content: styledText(block.content) };
    case "codeBlock": return { type: "codeBlock", props: { language: block.language ?? "" }, content: block.content };
    case "mdxDiagram": return { type: "mdxDiagram", props: { source: block.source, kind: block.kind, label: block.label } };
    case "mdxOpaque": return { type: "mdxOpaque", props: { source: block.source, label: block.label } };
    case "mdxPageBreak": return { type: "mdxPageBreak", props: { source: block.source } };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Read the editor's live blocks back into structural blocks, without `any`. */
function fromDocument(document: readonly unknown[], markdownFor: (index: number) => string): EditorBlock[] {
  const result: EditorBlock[] = [];
  document.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const type = stringOf(raw.type);
    const props: unknown = raw.props;
    const content: unknown = raw.content;
    const source = isRecord(props) ? stringOf(props.source) : "";
    if (type === "mdxDiagram") {
      result.push({ type: "mdxDiagram", source, kind: isRecord(props) ? stringOf(props.kind) || "mermaid" : "mermaid", label: isRecord(props) ? stringOf(props.label) || "Diagrama" : "Diagrama" });
      return;
    }
    if (type === "mdxOpaque") {
      result.push({ type: "mdxOpaque", source, label: isRecord(props) ? stringOf(props.label) || "Bloque MDX" : "Bloque MDX" });
      return;
    }
    if (type === "mdxPageBreak") {
      result.push({ type: "mdxPageBreak", source });
      return;
    }
    const runs: InlineRun[] = [];
    if (Array.isArray(content)) {
      for (const item of content) {
        if (!isRecord(item)) continue;
        const text = stringOf(item.text);
        if (!text) continue;
        const styles: unknown = item.styles;
        const style = (key: string): boolean => isRecord(styles) && styles[key] === true;
        runs.push({ text, ...(style("bold") ? { bold: true } : {}), ...(style("italic") ? { italic: true } : {}), ...(style("strike") ? { strike: true } : {}), ...(style("code") ? { code: true } : {}) });
      }
    }
    const inline = runs.length ? runs : parseInline(stringOf(content));
    if (type === "heading") {
      const level = isRecord(props) && typeof props.level === "number" ? Math.min(6, Math.max(1, props.level)) as 1 | 2 | 3 | 4 | 5 | 6 : 1;
      result.push({ type: "heading", level, content: inline });
    } else if (type === "bulletListItem") {
      result.push({ type: "bulletListItem", content: inline });
    } else if (type === "numberedListItem") {
      result.push({ type: "numberedListItem", content: inline });
    } else if (type === "quote") {
      result.push({ type: "quote", content: inline });
    } else if (type === "codeBlock") {
      result.push({ type: "codeBlock", content: inlineToMarkdown(inline), language: isRecord(props) ? stringOf(props.language) : "" });
    } else if (type === "paragraph") {
      result.push({ type: "paragraph", content: inline });
    } else {
      // Unknown BlockNote block (table, image, ...): keep its own markdown.
      const markdown = markdownFor(index);
      if (markdown.trim()) result.push({ type: "paragraph", content: [{ text: markdown.trim() }] });
    }
  });
  return result;
}

type MdxBlockEditorProps = {
  content: string;
  theme?: "light" | "dark";
  onContentChange: (content: string) => void;
};

export function MdxBlockEditor({ content, theme = "light", onContentChange }: MdxBlockEditorProps) {
  const interpreted = useMemo(() => interpretMdx(content), [content]);
  const initialBlocks = useMemo(() => mdxToEditorBlocks(interpreted).map(toPartialBlock), [interpreted]);
  const editor = useCreateBlockNote({ schema, dictionary: es, initialContent: initialBlocks }, []);
  const lastEmitted = useRef(content);
  const frontmatter = interpreted.frontmatter;
  const onContentChangeRef = useRef(onContentChange);
  onContentChangeRef.current = onContentChange;

  useEffect(() => {
    if (content === lastEmitted.current) return;
    const next = mdxToEditorBlocks(interpretMdx(content)).map(toPartialBlock);
    editor.replaceBlocks(editor.document, next);
    lastEmitted.current = content;
  }, [content, editor]);

  const handleChange = useCallback(() => {
    const document: readonly unknown[] = editor.document;
    const blocks = fromDocument(document, index => {
      const block = editor.document[index];
      try { return editor.blocksToMarkdownLossy(block ? [block] : []); } catch { return ""; }
    });
    const mdx = editorBlocksToMdx(frontmatter, blocks);
    lastEmitted.current = mdx;
    onContentChangeRef.current(mdx);
  }, [editor, frontmatter]);

  return (
    <MantineProvider withCssVariables={false} withGlobalClasses={false} forceColorScheme={theme}>
      <div data-testid="mdx-block-editor" className="min-h-96 rounded-md border border-border bg-background p-3">
        <BlockNoteView editor={editor} theme={theme} onChange={handleChange} />
      </div>
    </MantineProvider>
  );
}

export default MdxBlockEditor;
