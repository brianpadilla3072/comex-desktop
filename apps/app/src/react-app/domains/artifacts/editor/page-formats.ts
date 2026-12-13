/** Page formats and sheet estimation for the editor's A4 reference.
 *
 * A4 is the default. The sheet indicator divides the measured content height
 * by the printable height of one sheet at the current zoom; this is an
 * on-screen estimate, not a print-engine pagination (the PDF pipeline owns
 * real pagination). Pure module: no DOM.
 */

export type PageFormatId = "a4" | "letter" | "legal" | "a5" | "a3" | "custom";

export type PageFormat = {
  id: PageFormatId;
  name: string;
  widthMm: number;
  heightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
};

const MM_PER_INCH = 25.4;
const CSS_DPI = 96;

export const PAGE_FORMATS: Readonly<Record<PageFormatId, PageFormat>> = {
  a4: { id: "a4", name: "A4", widthMm: 210, heightMm: 297, marginTopMm: 22, marginBottomMm: 20 },
  letter: { id: "letter", name: "Carta (Letter)", widthMm: 216, heightMm: 279, marginTopMm: 20, marginBottomMm: 20 },
  legal: { id: "legal", name: "Legal", widthMm: 216, heightMm: 356, marginTopMm: 20, marginBottomMm: 20 },
  a5: { id: "a5", name: "A5", widthMm: 148, heightMm: 210, marginTopMm: 16, marginBottomMm: 16 },
  a3: { id: "a3", name: "A3", widthMm: 297, heightMm: 420, marginTopMm: 25, marginBottomMm: 25 },
  custom: { id: "custom", name: "Personalizado", widthMm: 210, heightMm: 297, marginTopMm: 20, marginBottomMm: 20 },
};

export const DEFAULT_PAGE_FORMAT: PageFormatId = "a4";

export function mmToCssPx(mm: number): number {
  return (mm / MM_PER_INCH) * CSS_DPI;
}

/** Printable height of one sheet in CSS pixels, scaled by the viewer zoom. */
export function sheetHeightPx(format: PageFormat, zoom: number): number {
  const usableMm = Math.max(20, format.heightMm - format.marginTopMm - format.marginBottomMm);
  return mmToCssPx(usableMm) * (zoom / 100);
}

export type SheetCount = { current: number; total: number; heightPx: number };

/** Estimate sheets from measured content height and scroll position. */
export function estimateSheets(contentHeightPx: number, scrollTopPx: number, format: PageFormat, zoom: number): SheetCount {
  const heightPx = sheetHeightPx(format, zoom);
  if (heightPx <= 0) return { current: 1, total: 1, heightPx: 0 };
  const total = Math.max(1, Math.ceil(contentHeightPx / heightPx));
  const current = Math.min(total, Math.max(1, Math.floor(scrollTopPx / heightPx) + 1));
  return { current, total, heightPx };
}

export function formatSheetLabel(count: SheetCount, format: PageFormat): string {
  return `Hoja ${count.current}/${count.total} · ${format.name}`;
}

/** Clamp custom dimensions so a bad number can never produce a 0px sheet. */
export function normalizePageFormat(format: PageFormat): PageFormat {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  return {
    ...format,
    widthMm: clamp(format.widthMm, 80, 500),
    heightMm: clamp(format.heightMm, 80, 700),
    marginTopMm: clamp(format.marginTopMm, 0, 80),
    marginBottomMm: clamp(format.marginBottomMm, 0, 80),
  };
}
