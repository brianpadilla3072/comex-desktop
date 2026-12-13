import { useState, type Ref, type ReactNode } from "react";
import type { UIMessage } from "ai";
import { Blocks, Clock, FileSpreadsheet, FileText, Globe, Link, Plus } from "lucide-react";
import type { SpecialistTask, SpecialistTaskSchedule } from "@/app/lib/openwork-server";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deriveOpenTargets, type OpenTarget } from "../artifacts/open-target";

export function conversationResources(messages: UIMessage[], verified: OpenTarget[]) {
  const userMessages = messages.filter(message => message.role === "user");
  const sources = deriveOpenTargets(userMessages);
  const sourceIds = new Set(sources.map(target => target.id));
  const images = userMessages.flatMap(message => message.parts.flatMap((part, index) =>
    part.type === "file" && part.mediaType.startsWith("image/") && /^(data:image\/|https?:\/\/)/.test(part.url)
      ? [{ id: `${message.id}:${index}`, name: part.filename || "Imagen adjunta", url: part.url }] : [])).map(image => ({ ...image, path: sources.find(target => target.kind === "file" && target.name === image.name)?.value }));
  return { sources: sources.filter(target => !images.some(image => image.name === target.name)), images, results: Array.from(new Map(verified.filter(target => !sourceIds.has(target.id) && target.exists !== false).map(target => [target.id, target])).values()) };
}

/** Artifacts from the project lead the card; chat files and browser tabs keep
 *  their previous relative order. The card itself only renders the first three. */
export function orderResourceCardTargets(verified: OpenTarget[], cardTargets: OpenTarget[]): OpenTarget[] {
  return [
    ...cardTargets.filter(target => target.kind === "artifact"),
    ...verified,
    ...cardTargets.filter(target => target.kind !== "artifact"),
  ];
}

/** Terse schedule label for a task card's «when» line. */
function scheduleShortLabel(schedule: SpecialistTaskSchedule): string {
  const clock = `${String(schedule.hour ?? 0).padStart(2, "0")}:${String(schedule.minute ?? 0).padStart(2, "0")}`;
  if (schedule.kind === "interval") return schedule.everyMinutes !== undefined && schedule.everyMinutes >= 60
    ? `Cada ${Math.round(schedule.everyMinutes / 60 * 10) / 10} h`
    : `Cada ${schedule.everyMinutes ?? 0} min`;
  if (schedule.kind === "daily") return `Diaria ${clock}`;
  if (schedule.kind === "weekly") return `Semanal ${clock}`;
  if (schedule.kind === "monthly") return `Día ${schedule.dayOfMonth ?? 1} ${clock}`;
  return "Una vez";
}

function taskWhenLine(task: SpecialistTask): string {
  if (task.running) return "En curso ahora";
  const label = scheduleShortLabel(task.schedule);
  if (task.nextRunAt === null) return label;
  const when = new Date(task.nextRunAt);
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const time = when.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const day = when.toDateString() === now.toDateString() ? "hoy"
    : when.toDateString() === tomorrow.toDateString() ? "mañana"
    : when.toLocaleDateString("es-AR", { day: "numeric", month: "short" });
  return `${label} · ${day} ${time}`;
}

function promptSummary(prompt: string): string {
  const text = prompt.replace(/\s+/g, " ").trim();
  return text.length > 110 ? `${text.slice(0, 110)}…` : text;
}

export function SessionResourcesCard(props: {
  agents?: ReactNode;
  messages: UIMessage[];
  targets: OpenTarget[];
  /** Scheduled tasks of the active application; undefined hides the section (feature off). */
  scheduledTasks?: SpecialistTask[];
  onOpenScheduledTasks?: () => void;
  onOpen: (target: OpenTarget) => void;
  onAddResult: () => void;
  onViewSources: () => void;
  sourceMenuHostRef: Ref<HTMLDivElement>;
}) {
  const { sources, images, results } = conversationResources(props.messages, props.targets);
  const [image, setImage] = useState<{ name: string; url: string } | null>(null);
  const rowClass = "h-8 w-full justify-start gap-2.5 rounded-md px-1 text-sm font-normal text-dls-secondary hover:text-dls-text";
  function targetRow(target: OpenTarget) {
    const label = target.kind === "url" ? target.name.replace(/^https?:\/\//, "").replace(/\/$/, "") : target.name;
    const Icon = target.kind === "url" || target.preview === "browser" ? Globe
      : target.preview === "sheet" ? FileSpreadsheet
        : target.kind === "artifact" ? Blocks
          : FileText;
    return <Button key={target.id} variant="ghost" className={rowClass} title={target.value}
      onClick={() => props.onOpen(target)}>
      <Icon strokeWidth={1.5} className="size-4 shrink-0 text-dls-text" />
      <span className="min-w-0 truncate">{label}</span>
    </Button>;
  }
  const imageRow = (item: { id: string; name: string; url: string }) => <Button key={item.id} variant="ghost" className={rowClass} title={item.name} onClick={() => setImage(item)}>
    <img src={item.url} alt="" className="size-5 shrink-0 rounded-sm border border-dls-border object-cover" />
    <span className="min-w-0 truncate">{item.name}</span>
  </Button>;
  return <>
    <aside aria-label="Resultados y fuentes" className="space-y-4 overflow-hidden rounded-[var(--dls-radius)] bg-dls-active p-4 text-dls-text" data-testid="session-resources-card">
      {props.scheduledTasks ? <section aria-label="Tareas programadas">
        <div className="mb-1 flex h-6 items-center text-xs font-medium text-dls-secondary">Tareas programadas</div>
        {!props.scheduledTasks.length && <p className="px-1 py-1 text-xs text-dls-secondary">Sin tareas programadas</p>}
        <div className="space-y-1">
          {props.scheduledTasks.slice(0, 2).map(task => <Button key={task.id} variant="ghost" disabled={!props.onOpenScheduledTasks} onClick={() => props.onOpenScheduledTasks?.()} className="h-auto w-full justify-start gap-2.5 rounded-lg px-2 py-2 text-left hover:text-dls-text" title={task.name}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground/10 text-dls-text" aria-hidden="true"><Clock strokeWidth={1.5} className="size-4" /></span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-normal text-dls-text">{task.name}</span>
              <span className="block truncate text-xs text-dls-secondary">{taskWhenLine(task)}</span>
              <span className="block text-xs font-normal text-dls-secondary line-clamp-2">{promptSummary(task.prompt)}</span>
            </span>
          </Button>)}
        </div>
        {props.scheduledTasks.length > 2 ? <p className="px-1 pt-1 text-xs text-dls-secondary">+{props.scheduledTasks.length - 2} más</p> : null}
      </section> : null}
      <section aria-label="Resultados">
        <div className="mb-1 flex h-6 items-center justify-between text-xs font-medium text-dls-secondary">Resultados
          <Button variant="ghost" size="icon" className="size-6 rounded-full text-dls-secondary hover:text-dls-text" aria-label="Agregar resultado" onClick={props.onAddResult}><Plus strokeWidth={1.5} className="size-4" /></Button>
        </div>
        {results.slice(0, 3).map(targetRow)}
        {!results.length && <p className="px-1 py-1 text-xs text-dls-secondary">Sin resultados</p>}
      </section>
      {props.agents ? <section aria-label="Subagentes"><div className="mb-1 flex h-6 items-center text-xs font-medium text-dls-secondary">Subagentes</div>{props.agents}</section> : null}
      <section aria-label="Fuentes">
        <div className="mb-1 flex h-6 items-center justify-between text-xs font-medium text-dls-secondary">Fuentes
          <div ref={props.sourceMenuHostRef} />
        </div>
        {images.slice(0, 3).map(imageRow)}
        {sources.slice(0, Math.max(0, 3 - images.length)).map(targetRow)}
        {!sources.length && !images.length && <p className="px-1 py-1 text-xs text-dls-secondary">Sin fuentes</p>}
        <Button variant="ghost" className="mt-1 h-7 gap-2.5 rounded-md px-1 text-xs font-normal text-dls-secondary hover:text-dls-text" onClick={props.onViewSources}><Link strokeWidth={1.5} className="size-4" />Ver todo</Button>
      </section>
    </aside>
    <Dialog open={Boolean(image)} onOpenChange={open => { if (!open) setImage(null); }}><DialogContent className="sm:max-w-4xl"><DialogHeader><DialogTitle>{image?.name}</DialogTitle></DialogHeader>{image && <img src={image.url} alt={image.name} className="max-h-[75vh] w-full object-contain" />}</DialogContent></Dialog>
  </>;
}
