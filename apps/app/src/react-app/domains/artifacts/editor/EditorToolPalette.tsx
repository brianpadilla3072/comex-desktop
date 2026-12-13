/** @jsxImportSource react */
/** Named tool palette. Every edit/action in the editor is a discoverable tool
 *  with its own name, so the person (or the agent, via openwork-editor-tool)
 *  can run any of them by id. Portaled popover: no unportaled-popup finding. */

import { useMemo, useState } from "react";
import { Search, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EDITOR_TOOLS, GROUP_LABELS, type EditorTool, type EditorToolGroup } from "./tools";

export type EditorToolPaletteProps = {
  onTool: (toolId: string) => void;
  instanceName: string;
};

const GROUPS: readonly EditorToolGroup[] = ["estructura", "diagramas", "bloques", "salida", "vista"];

export function EditorToolPalette({ onTool, instanceName }: EditorToolPaletteProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const grouped = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const matches = EDITOR_TOOLS.filter(tool => !needle || `${tool.name} ${tool.description} ${tool.keywords} ${tool.id}`.toLocaleLowerCase().includes(needle));
    return GROUPS.map(group => ({ group, tools: matches.filter(tool => tool.group === group) })).filter(entry => entry.tools.length > 0);
  }, [query]);

  const run = (tool: EditorTool) => {
    onTool(tool.id);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2" aria-label="Herramientas del editor" title={`Herramientas · ${instanceName}`} />}>
        <Wrench className="size-3.5" /><span className="hidden sm:inline">Herramientas</span>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-80 gap-2 p-2">
        <div className="grid gap-2">
          <div className="px-1">
            <p className="text-xs font-medium text-foreground">Herramientas · {EDITOR_TOOLS.length}</p>
            <p className="text-xs text-muted-foreground">{instanceName}</p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Buscar herramienta" placeholder="Buscar herramienta…" className="h-8 pl-7 text-xs" value={query} onChange={event => setQuery(event.currentTarget.value)} />
          </div>
          <div className="max-h-72 overflow-y-auto">
            {grouped.length ? grouped.map(entry => (
              <div key={entry.group} className="mb-2">
                <p className="px-1 py-1 text-xs font-medium text-muted-foreground">{GROUP_LABELS[entry.group]}</p>
                <div className="grid gap-0.5">
                  {entry.tools.map(tool => (
                    <button key={tool.id} type="button" data-tool-id={tool.id} className="w-full rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none" onClick={() => run(tool)}>
                      <span className="block text-xs font-medium text-foreground">{tool.name}</span>
                      <span className="block text-xs text-muted-foreground">{tool.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            )) : <p className="px-2 py-3 text-xs text-muted-foreground">Sin herramientas para «{query}».</p>}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
