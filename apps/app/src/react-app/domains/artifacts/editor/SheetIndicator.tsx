/** @jsxImportSource react */
/** "Hoja 1/150" indicator, bottom-right, A4 by default and editable.
 *
 * The estimate divides the measured document height by one printable A4
 * sheet (at 96 CSS dpi, margins subtracted). It is deliberately an on-screen
 * estimate: real pagination belongs to the PDF print master.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { estimateSheets, formatSheetLabel, normalizePageFormat, PAGE_FORMATS, type PageFormat, type PageFormatId, type SheetCount } from "./page-formats";

export type SheetIndicatorProps = {
  contentRef: RefObject<HTMLDivElement | null>;
  zoom: number;
  /** Re-measure when the document or view mode changes. */
  revision: string;
  format: PageFormat;
  onFormatChange: (format: PageFormat) => void;
  /** Controlled by the "Formato de hoja" tool. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function SheetIndicator({ contentRef, zoom, revision, format, onFormatChange, open: controlledOpen, onOpenChange }: SheetIndicatorProps) {
  const [count, setCount] = useState<SheetCount>({ current: 1, total: 1, heightPx: 0 });
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => { setInternalOpen(next); onOpenChange?.(next); };
  const frame = useRef<number | null>(null);

  const measure = useCallback(() => {
    const element = contentRef.current;
    if (!element) return;
    // `zoom` scales layout; divide back to logical px so A4 stays the
    // reference no matter how far the person zooms in or out.
    const scale = Math.max(0.5, zoom / 100);
    const height = element.scrollHeight / scale;
    const top = element.scrollTop / scale;
    setCount(estimateSheets(height, top, normalizePageFormat(format), 100));
  }, [contentRef, zoom, format]);

  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const schedule = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => { frame.current = null; measure(); });
    };
    schedule();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(element);
    for (const child of Array.from(element.children)) observer?.observe(child);
    element.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer?.disconnect();
      element.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [contentRef, measure, revision]);

  const pick = (id: PageFormatId) => {
    onFormatChange(normalizePageFormat({ ...PAGE_FORMATS[id] }));
    setOpen(false);
  };

  const custom = (patch: Partial<PageFormat>) => {
    onFormatChange(normalizePageFormat({ ...format, id: "custom", ...patch }));
  };

  return (
    <div
      data-testid="sheet-indicator"
      data-page-format={format.id}
      data-sheet-current={count.current}
      data-sheet-total={count.total}
      className="pointer-events-auto absolute right-3 bottom-2 z-30 flex items-center gap-1 rounded-md border border-border bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur-sm"
      title={`Estimación sobre ${format.name} (${format.widthMm} × ${format.heightMm} mm). El PDF paginado puede diferir.`}
    >
      <span className="tabular-nums" aria-live="polite">{formatSheetLabel(count, format)}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="size-5" aria-label="Cambiar formato de hoja" />}>
          <span aria-hidden="true" className="text-xs leading-none">⚙</span>
        </PopoverTrigger>
        <PopoverContent align="end" side="top" className="w-64 gap-2 p-3">
          <div className="grid gap-1">
            <p className="text-xs font-medium text-foreground">Formato de hoja</p>
            <p className="text-xs text-muted-foreground">A4 es la referencia. Cambialo y las hojas se recalculan.</p>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {Object.values(PAGE_FORMATS).map(entry => (
              <Button key={entry.id} type="button" size="sm" variant={format.id === entry.id ? "secondary" : "outline"} className="h-7 justify-start px-2 text-xs" onClick={() => pick(entry.id)}>
                {entry.name}
              </Button>
            ))}
          </div>
          <div className="grid gap-2 border-t border-border pt-2">
            <p className="text-xs font-medium text-foreground">Personalizado (mm)</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">Ancho
                <Input type="number" min={80} max={500} value={format.widthMm} aria-label="Ancho de hoja" onChange={event => custom({ widthMm: Number(event.currentTarget.value) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">Alto
                <Input type="number" min={80} max={700} value={format.heightMm} aria-label="Alto de hoja" onChange={event => custom({ heightMm: Number(event.currentTarget.value) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">Margen sup.
                <Input type="number" min={0} max={80} value={format.marginTopMm} aria-label="Margen superior" onChange={event => custom({ marginTopMm: Number(event.currentTarget.value) })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">Margen inf.
                <Input type="number" min={0} max={80} value={format.marginBottomMm} aria-label="Margen inferior" onChange={event => custom({ marginBottomMm: Number(event.currentTarget.value) })} />
              </label>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
