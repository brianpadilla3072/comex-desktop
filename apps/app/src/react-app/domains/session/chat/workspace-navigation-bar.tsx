/** @jsxImportSource react */
import { useEffect, useRef, type ReactNode } from "react"
import { Bot, ArrowLeft, ArrowRight, FileText, FolderOpen, Globe, Link, PanelLeft, Plus, TerminalSquare, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { ActionContextMenu } from "@/components/ui/action-context-menu"
import type { MenuAction } from "@/components/ui/action-menu-model"
import { buildTabReference } from "../../artifacts/editor/identity"
import { buildTabActions } from "../../artifacts/editor/tab-actions"
import { toast } from "@/components/ui/sonner"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { usePlatform } from "../../../kernel/platform"
import type { WorkspaceResourceTab } from "./workspace-resource-store"
import type { WorkbenchSessionTab } from "./workbench-store"

export function WorkspaceNavigationBar(props: {
  canGoBack: boolean; canGoForward: boolean
  onHistory: (direction: "back" | "forward") => void
  onToggleSidebar: () => void; onTogglePanel?: () => void
  onNewChat: () => void; onSettings: () => void; onFind?: () => void
}) {
  const platform = usePlatform()
  const openWeb = async () => {
    const invokeDesktop = window.__OPENWORK_ELECTRON__?.invokeDesktop;
    if (typeof invokeDesktop !== "function") {
      toast.error("Esta opción solo funciona en la app de escritorio.");
      return;
    }
    try {
      const result = await invokeDesktop("openWebInBrowser") as { ok: boolean; url?: string; error?: string };
      if (result?.ok) toast.success(`Web abierta en el navegador: ${result.url ?? ""}`);
      else toast.error(result?.error ?? "No se pudo abrir el navegador.");
    } catch {
      toast.error("No se pudo abrir el navegador.");
    }
  };
  return <div data-workspace-menu-bar className="flex h-10 shrink-0 items-center gap-1 border-b border-border bg-sidebar px-2 text-muted-foreground max-md:hidden electron:titlebar-drag electron:pr-32 mac:mac-window-controls-inset">
    <Button variant="ghost" size="icon-sm" aria-label="Atrás" disabled={!props.canGoBack} onClick={() => props.onHistory("back")} className="titlebar-no-drag"><ArrowLeft className="size-4" /></Button>
    <Button variant="ghost" size="icon-sm" aria-label="Adelante" disabled={!props.canGoForward} onClick={() => props.onHistory("forward")} className="titlebar-no-drag"><ArrowRight className="size-4" /></Button>
    <Button variant="ghost" size="icon-sm" aria-label="Mostrar u ocultar panel lateral" onClick={props.onToggleSidebar} className="mr-2 titlebar-no-drag"><PanelLeft className="size-4" /></Button>
    <nav aria-label="Menú de la aplicación" className="flex items-center gap-1 titlebar-no-drag">
      <DropdownMenu><DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="font-normal titlebar-no-drag">Archivo</Button>} /><DropdownMenuContent align="start">
        <DropdownMenuItem onClick={props.onNewChat}>Nuevo chat</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={props.onSettings}>Configuración</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
      <DropdownMenu><DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="font-normal titlebar-no-drag">Edición</Button>} /><DropdownMenuContent align="start">
        <DropdownMenuItem onClick={() => document.execCommand("undo")}>Deshacer</DropdownMenuItem><DropdownMenuItem onClick={() => document.execCommand("redo")}>Rehacer</DropdownMenuItem><DropdownMenuSeparator />
        <DropdownMenuItem disabled={!props.onFind} onClick={props.onFind}>Buscar en la conversación</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
      <DropdownMenu><DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="font-normal titlebar-no-drag">Ver</Button>} /><DropdownMenuContent align="start">
        <DropdownMenuItem onClick={props.onToggleSidebar}>Mostrar u ocultar panel lateral</DropdownMenuItem><DropdownMenuItem disabled={!props.onTogglePanel} onClick={props.onTogglePanel}>Mostrar u ocultar panel derecho</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={() => void openWeb()}>Ir a web</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
      <DropdownMenu><DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="font-normal titlebar-no-drag">Ayuda</Button>} /><DropdownMenuContent align="start">
        <DropdownMenuItem onClick={() => platform.openLink("https://openworklabs.com/docs")}>Documentación de OpenWork</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
    </nav>
  </div>
}

export function ConversationTabs(props: {
  tabs: WorkbenchSessionTab[]; workspaceId: string; sessionId: string | null
  onSelect: (tab: WorkbenchSessionTab) => void
  onClose: (tab: WorkbenchSessionTab) => void
  onNew: () => void
  resources?: WorkspaceResourceTab[]; activeResourceId?: string | null
  onSelectResource?: (id: string | null) => void; onCloseResource?: (tab: WorkspaceResourceTab) => void
  split?: boolean; extraAction?: ReactNode
}) {
  // With many tabs the active one could sit off-screen: keep it (and the "+" next to it) in view.
  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.sessionId, props.activeResourceId, props.tabs.length]);
  // Tabs show only a short slice of the name (truncated, never over the close button); hovering
  // a tab for a moment shows the full name in a balloon, Chrome-style (1 s provider delay here).
  return <TooltipProvider delay={1000}><nav ref={navRef} aria-label="Conversaciones abiertas" data-conversation-tabs className="titlebar-no-drag flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:thin]">
    {props.tabs.map(tab => <div key={`${tab.workspaceId}:${tab.sessionId}`} className={`group flex h-8 max-w-64 shrink-0 items-center gap-1 rounded-lg border px-1 titlebar-no-drag ${(!props.activeResourceId || props.split) && tab.workspaceId === props.workspaceId && tab.sessionId === props.sessionId ? "border-border bg-muted" : "border-transparent text-muted-foreground"}`}>
      <Tooltip><TooltipTrigger render={<Button variant="ghost" size="sm" className="min-w-0 shrink justify-start overflow-hidden px-2 font-normal titlebar-no-drag" aria-current={(!props.activeResourceId || props.split) && tab.workspaceId === props.workspaceId && tab.sessionId === props.sessionId ? "page" : undefined} onClick={() => { props.onSelectResource?.(null); props.onSelect(tab) }}><span className="min-w-0 truncate">{tab.title || "Nuevo chat"}</span></Button>} /><TooltipContent side="bottom">{tab.title || "Nuevo chat"}</TooltipContent></Tooltip>
      <Button variant="ghost" size="icon-xs" className="shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100 titlebar-no-drag" aria-label={`Cerrar pestaña ${tab.title || "Nuevo chat"}`} onClick={() => props.onClose(tab)}><X className="size-3" /></Button>
    </div>)}
    {!props.sessionId ? <Button variant="ghost" size="sm" className={`shrink-0 rounded-lg border px-3 py-1.5 text-sm titlebar-no-drag ${!props.activeResourceId ? "border-border bg-muted" : "border-transparent text-muted-foreground"}`} onClick={() => props.onSelectResource?.(null)}>Nuevo chat</Button> : null}
    {props.resources?.map(tab => {
      const Icon = tab.kind === "agents" ? Bot : tab.kind === "sources" ? Link : tab.kind === "terminal" ? TerminalSquare : tab.kind === "files" ? FolderOpen : tab.kind === "page" || tab.kind === "artifact" ? FileText : Globe
      const resource = tab.kind === "page" || tab.kind === "artifact" ? tab.path : tab.kind === "browser" ? tab.url : undefined
      const ref = buildTabReference({
        kind: tab.kind,
        tabId: tab.id,
        label: tab.title || "Nuevo chat",
        ...(resource ? { resource } : {}),
        ...(props.workspaceId ? { workspaceId: props.workspaceId } : {}),
        ...(props.sessionId ? { sessionId: props.sessionId } : {}),
      })
      const actions: MenuAction[] = buildTabActions(ref, {
        onCopied: message => toast.success(message),
        onClose: () => props.onCloseResource?.(tab),
      })
      return <div key={tab.id} className={`group flex h-8 max-w-64 shrink-0 items-center gap-1 rounded-lg border px-1 titlebar-no-drag ${props.activeResourceId === tab.id ? "border-border bg-muted" : "border-transparent text-muted-foreground"}`}>
        <Tooltip><ActionContextMenu actions={actions} contentClassName="w-56" render={<TooltipTrigger render={<Button variant="ghost" size="sm" className="min-w-0 shrink justify-start overflow-hidden gap-2 px-2 font-normal titlebar-no-drag" aria-current={props.activeResourceId === tab.id ? "page" : undefined} onClick={() => props.onSelectResource?.(tab.id)}><Icon className="size-3.5 shrink-0" /><span className="min-w-0 truncate">{tab.title}</span></Button>} />} /><TooltipContent side="bottom">{tab.title}</TooltipContent></Tooltip>
        <Button variant="ghost" size="icon-xs" className="titlebar-no-drag" aria-label={`Cerrar pestaña ${tab.title}`} onClick={() => props.onCloseResource?.(tab)}><X className="size-3" /></Button>
      </div>
    })}
    {props.extraAction}
    <Button variant="ghost" size="icon-sm" className="shrink-0 titlebar-no-drag" aria-label="Abrir nueva pestaña" onClick={props.onNew}><Plus className="size-4" /></Button>
  </nav></TooltipProvider>
}
