import { describe, expect, test } from "bun:test";
import {
  DEFAULT_PAGE_FORMAT, PAGE_FORMATS, estimateSheets, formatSheetLabel,
  mmToCssPx, normalizePageFormat, sheetHeightPx,
} from "../src/react-app/domains/artifacts/editor/page-formats";
import {
  EDITOR_TOOLS, EDITOR_TOOL_EVENT, applyEditorTool, findEditorTool, isInsertTool,
} from "../src/react-app/domains/artifacts/editor/tools";

describe("hoja A4 como referencia", () => {
  test("A4 es el formato por defecto y es modificable", () => {
    expect(DEFAULT_PAGE_FORMAT).toBe("a4");
    expect(PAGE_FORMATS.a4.heightMm).toBe(297);
    expect(PAGE_FORMATS.a4.widthMm).toBe(210);
    expect(PAGE_FORMATS.letter.heightMm).not.toBe(PAGE_FORMATS.a4.heightMm);
    expect(mmToCssPx(25.4)).toBeCloseTo(96, 5);
  });

  test("la altura útil de A4 descuenta márgenes y escala con el zoom", () => {
    const base = sheetHeightPx(PAGE_FORMATS.a4, 100);
    expect(base).toBeGreaterThan(900);
    expect(base).toBeLessThan(1000);
    expect(sheetHeightPx(PAGE_FORMATS.a4, 200)).toBeCloseTo(base * 2, 5);
    expect(sheetHeightPx(PAGE_FORMATS.a5, 100)).toBeLessThan(base);
  });

  test("Hoja 1/150: total y hoja actual según scroll", () => {
    const page = sheetHeightPx(PAGE_FORMATS.a4, 100);
    const estimate = estimateSheets(page * 150, 0, PAGE_FORMATS.a4, 100);
    expect(estimate.total).toBe(150);
    expect(estimate.current).toBe(1);
    expect(formatSheetLabel(estimate, PAGE_FORMATS.a4)).toBe("Hoja 1/150 · A4");
    const middle = estimateSheets(page * 150, page * 42.5, PAGE_FORMATS.a4, 100);
    expect(middle.current).toBe(43);
    const end = estimateSheets(page * 150, page * 10_000, PAGE_FORMATS.a4, 100);
    expect(end.current).toBe(150);
  });

  test("cambiar de formato cambia el número de hojas", () => {
    const height = 5000;
    const a4 = estimateSheets(height, 0, PAGE_FORMATS.a4, 100);
    const a3 = estimateSheets(height, 0, PAGE_FORMATS.a3, 100);
    expect(a3.total).toBeLessThan(a4.total);
    expect(estimateSheets(0, 0, PAGE_FORMATS.a4, 100).total).toBe(1);
  });

  test("valores inválidos no producen hojas de 0px", () => {
    const bad = normalizePageFormat({ ...PAGE_FORMATS.a4, id: "custom", heightMm: Number.NaN, marginTopMm: 999 });
    expect(bad.heightMm).toBeGreaterThan(0);
    expect(sheetHeightPx(bad, 100)).toBeGreaterThan(0);
  });
});

describe("herramientas con nombre", () => {
  test("todas las tools tienen id único y nombre", () => {
    const ids = EDITOR_TOOLS.map(tool => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const tool of EDITOR_TOOLS) {
      expect(tool.name.length).toBeGreaterThan(2);
      expect(tool.description.length).toBeGreaterThan(2);
      expect(tool.group).toBeTruthy();
    }
    expect(EDITOR_TOOL_EVENT).toBe("openwork-editor-tool");
    expect(findEditorTool("chapter")?.name).toBe("Nuevo capítulo");
    expect(findEditorTool("no-existe")).toBeUndefined();
  });

  test("las tools de inserción transforman el contenido de forma pura", () => {
    const result = applyEditorTool("# Libro\n", "chapter", 8, 8);
    expect(result?.content).toContain("# Nuevo capítulo");
    expect(result?.content).toContain("# Libro");
    expect(isInsertTool(findEditorTool("chapter")!)).toBe(true);
    expect(isInsertTool(findEditorTool("export-pdf")!)).toBe(false);
  });

  test("negrita envuelve la selección y las tools de acción no cambian el texto", () => {
    const bold = applyEditorTool("hola mundo", "bold", 5, 10);
    expect(bold?.content).toBe("hola **mundo**");
    expect(applyEditorTool("# Libro", "export-pdf", 0, 0)).toBeNull();
    expect(applyEditorTool("# Libro", "no-existe", 0, 0)).toBeNull();
  });

  test("los cuatro tipos de diagrama tienen su propia tool con nombre y snippet", () => {
    for (const id of ["diagram-mermaid", "diagram-d2", "diagram-flow", "diagram-whiteboard"]) {
      const tool = findEditorTool(id);
      expect(tool?.name.length).toBeGreaterThan(3);
      expect(tool?.group).toBe("diagramas");
      expect(tool?.snippet).toBeTruthy();
    }
  });
});
