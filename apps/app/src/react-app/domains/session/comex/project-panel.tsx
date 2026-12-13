/** @jsxImportSource react */
import { useComexWorkspaceEnabled } from "../../cloud/desktop-config-provider";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Clock, FileText, Globe, Link, Plus, RefreshCw } from "lucide-react";
import { OpenworkServerError, type OpenworkServerClient, type SpecialistTaskSchedule } from "@/app/lib/openwork-server";
import { useSpecialistApplications } from "@/react-app/domains/specialists/provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { openTargetFromWorkspaceFile, type OpenTarget } from "../artifacts/open-target";

import { ScopedMemoryPanel } from "./scoped-memory-panel";
import { ComexContinuityPanel } from "./continuity-panel";
import { TaskContinuityPanel } from "./task-panel";
import { ComexGitPanel } from "./git-panel";
import { AgentEcosystemPanel } from "./agent-ecosystem-panel";
import { ConversationIsolationPanel } from "./task-isolation-panel";
import { readMemoryDraft, writeMemoryDraft } from "./memory-draft";

const projectPath = "comex/estado.md";

/** Terse schedule label for the panel's task rows (the name ellipsizes before this). */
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
const memoryEmpty = "# Notas de esta sesión\n\n## Objetivo\n\n## Avances y decisiones\n\n## Próximo paso\n";

export function ComexProjectPanel({ client, workspaceId, sessionId, onOpenTarget, onOpenBrowser }: {
  client: OpenworkServerClient; workspaceId: string; sessionId: string;
  onOpenTarget: (target: OpenTarget) => void; onOpenBrowser?: () => void;
}) {
  const referenceLayout = useComexWorkspaceEnabled();
  const features = useQuery({ queryKey: ["comex-feature", client.baseUrl], queryFn: () => client.getComexFeatures(), retry: false, staleTime: 15_000, refetchInterval: 15_000 });
  const files = useQuery({ queryKey: ["comex-files", client.baseUrl, workspaceId], queryFn: () => client.listWorkspaceFiles(workspaceId), refetchInterval: 15_000, retry: false });
  const specialist = useSpecialistApplications();
  const scheduledTasksEnabled = referenceLayout && !!specialist?.active?.id && specialist.catalog?.scheduledTasksEnabled === true;
  const scheduledTasks = useQuery({
    queryKey: ["specialist-tasks-panel", client.baseUrl, specialist?.active?.id],
    queryFn: () => client.getSpecialistTasks(specialist!.active!.id),
    enabled: scheduledTasksEnabled, refetchInterval: 15_000, retry: false, staleTime: 15_000,
  });
  const [allScheduledTasks, setAllScheduledTasks] = useState(false);
  const scheduled = (scheduledTasks.data?.tasks ?? [])
    .filter(task => task.enabled || task.running)
    .sort((a, b) => (a.nextRunAt ?? Number.MAX_SAFE_INTEGER) - (b.nextRunAt ?? Number.MAX_SAFE_INTEGER));
  const [allResults, setAllResults] = useState(false);
  const [allSources, setAllSources] = useState(false);
  const [mode, setMode] = useState<"project" | "session">("project");
  const safeSession = /^[A-Za-z0-9_-]{1,256}$/.test(sessionId);
  const path = mode === "project" ? projectPath : `comex/sesiones/${safeSession ? sessionId : "invalid"}.md`;
  const openFile = (filename: string) => {
    const target = openTargetFromWorkspaceFile(filename);
    if (target) onOpenTarget({ ...target, fileScope: "workspace" });
  };
  const results = (files.data?.items ?? []).filter(item => item.kind === "file" && /\.(docx|xlsx|pdf|csv|png|pptx)$/i.test(item.path));
  const sources = (files.data?.items ?? []).filter(item => item.kind === "file" && /(?:^|\/)(?:fuentes|cumplimiento|consigna)\.md$/i.test(item.path));
  return <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4" data-testid="comex-project-panel">
    <section>
      <div className="mb-2 flex items-center"><h2 className="flex-1 text-sm font-medium">{referenceLayout ? "Resultados" : "Resultados del proyecto"}</h2><Button variant="ghost" size="icon-sm" aria-label="Actualizar archivos" disabled={files.isFetching} onClick={() => void files.refetch()}><RefreshCw className={files.isFetching ? "animate-spin" : ""} /></Button></div>
      {files.isLoading ? <div role="status" aria-label="Buscando archivos del proyecto" className="space-y-2"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div> : files.isError ? <p role="alert" className="text-xs text-muted-foreground">No pude leer los archivos. Vuelve a intentar con Actualizar archivos.</p> : !results.length ? <p className="text-xs text-muted-foreground">Todavía no hay documentos. Pide el informe o la planilla en el chat.</p> : <ul className="space-y-1">{(referenceLayout && !allResults ? results.slice(0, 5) : results).map(item => <li key={item.path}><Button variant="ghost" className="w-full justify-start gap-2 rounded-lg text-left" onClick={() => openFile(item.path)}><FileText className="shrink-0" /><span className="truncate">{item.path.split("/").pop()}</span></Button></li>)}</ul>}
      {referenceLayout && results.length > 5 ? <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" onClick={() => setAllResults(value => !value)}>{allResults ? "Mostrar menos" : `Ver todos (${results.length})`}</Button> : null}
    </section>
    {scheduledTasksEnabled && scheduledTasks.isSuccess ? <section aria-label="Tareas programadas">
      <div className="mb-1 flex h-6 items-center text-xs font-medium text-dls-secondary">Tareas programadas</div>
      {!scheduled.length && <p className="px-1 py-1 text-xs text-dls-secondary">Sin tareas programadas</p>}
      {(allScheduledTasks ? scheduled : scheduled.slice(0, 3)).map(task => <Button key={task.id} variant="ghost" className="h-8 w-full justify-start gap-2.5 rounded-md px-1 text-sm font-normal text-dls-secondary hover:text-dls-text" title={task.name} onClick={() => specialist?.library()}><Clock strokeWidth={1.5} className="size-4 shrink-0 text-dls-text" /><span className="min-w-0 flex-1 truncate text-left">{task.name}</span><span className="shrink-0 text-xs text-dls-secondary">{task.running ? "En curso" : scheduleShortLabel(task.schedule)}</span></Button>)}
      {scheduled.length > 3 ? <Button variant="ghost" className="mt-1 h-7 gap-2.5 rounded-md px-1 text-xs font-normal text-dls-secondary hover:text-dls-text" onClick={() => setAllScheduledTasks(value => !value)}><Link strokeWidth={1.5} className="size-4" />{allScheduledTasks ? "Ver menos" : "Ver todo"}</Button> : null}
    </section> : null}
    {referenceLayout ? <section aria-label="Fuentes">
      {/* Same compact card look as the session resources card: small header with the add
          button, up to three icon+name rows, then «Ver todo» when there is more. */}
      <div className="mb-1 flex h-6 items-center justify-between text-xs font-medium text-dls-secondary">Fuentes
        {onOpenBrowser ? <Button variant="ghost" size="icon" className="size-6 rounded-full text-dls-secondary hover:text-dls-text" aria-label="Agregar fuentes desde el navegador" title="Agregar fuentes desde el navegador" onClick={onOpenBrowser}><Plus strokeWidth={1.5} className="size-4" /></Button> : null}
      </div>
      {!sources.length && <p className="px-1 py-1 text-xs text-dls-secondary">Sin fuentes</p>}
      {(allSources ? sources : sources.slice(0, 3)).map(item => <Button key={item.path} variant="ghost" className="h-8 w-full justify-start gap-2.5 rounded-md px-1 text-sm font-normal text-dls-secondary hover:text-dls-text" title={item.path} onClick={() => openFile(item.path)}><BookOpen strokeWidth={1.5} className="size-4 shrink-0 text-dls-text" /><span className="min-w-0 truncate">{item.path.split("/").pop()}</span></Button>)}
      {sources.length > 3 ? <Button variant="ghost" className="mt-1 h-7 gap-2.5 rounded-md px-1 text-xs font-normal text-dls-secondary hover:text-dls-text" onClick={() => setAllSources(value => !value)}><Link strokeWidth={1.5} className="size-4" />{allSources ? "Ver menos" : "Ver todo"}</Button> : null}
      {onOpenBrowser && <Button variant="ghost" className="mt-2 w-full justify-start gap-2 rounded-lg" onClick={onOpenBrowser}><Globe />Abrir navegador</Button>}
    </section> : <section>
      <h2 className="mb-2 text-sm font-medium">Fuentes y cumplimiento</h2>
      {!sources.length && <p className="text-xs text-muted-foreground">Los registros de fuentes y requisitos aparecerán cuando se guarden.</p>}
      {sources.map(item => <Button key={item.path} variant="ghost" className="w-full justify-start gap-2 rounded-lg" onClick={() => openFile(item.path)}><BookOpen /><span className="truncate">{item.path}</span></Button>)}
      {onOpenBrowser && <Button variant="ghost" className="mt-2 w-full justify-start gap-2 rounded-lg" onClick={onOpenBrowser}><Globe />Abrir navegador</Button>}
    </section>}
    <ProjectDisclosure collapsible={referenceLayout} title="Herramientas del proyecto" legacyTitle=""><div className="flex flex-col gap-5">
    {!features.isError && features.data?.taskContinuity && <TaskContinuityPanel key={`${workspaceId}:${sessionId}`} client={client} workspaceId={workspaceId} sessionId={sessionId} />}
    {!features.isError && features.data?.comexContinuity && <ComexContinuityPanel key={`${workspaceId}:${sessionId}`} client={client} workspaceId={workspaceId} sessionId={sessionId} />}
    {!features.isError && features.data?.comexGitWorkspace && <ComexGitPanel key={`${workspaceId}:${sessionId}`} client={client} workspaceId={workspaceId} sessionId={features.data?.taskContinuity ? sessionId : undefined} />}
    {!features.isError && features.data?.agentEcosystem && <AgentEcosystemPanel key={workspaceId} client={client} workspaceId={workspaceId} />}
    {!features.isError && features.data?.taskIsolationReview && <ConversationIsolationPanel key={`${workspaceId}:${sessionId}:isolation`} client={client} workspaceId={workspaceId} sessionId={sessionId} />}
    </div></ProjectDisclosure>
    <ProjectDisclosure collapsible={referenceLayout} title="Memoria">
      {features.data?.comexScopedMemory ? <ScopedMemoryPanel client={client} workspaceId={workspaceId} sessionId={sessionId} /> : <>
      <div className="mb-3 flex gap-1" role="group" aria-label="Alcance de la memoria">
        <Button variant={mode === "project" ? "secondary" : "ghost"} size="sm" aria-pressed={mode === "project"} onClick={() => setMode("project")}>Proyecto</Button>
        <Button variant={mode === "session" ? "secondary" : "ghost"} size="sm" aria-pressed={mode === "session"} disabled={!safeSession} onClick={() => setMode("session")}>Esta sesión</Button>
      </div>
      <MemoryEditor key={`${client.baseUrl}:${workspaceId}:${path}`} client={client} workspaceId={workspaceId} path={path} />
      </>}
      {features.data?.comexScopedMemory && <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer text-xs text-muted-foreground">Notas anteriores</summary><div className="mt-3 space-y-3"><div className="flex gap-1" role="group" aria-label="Alcance de notas anteriores"><Button variant={mode === "project" ? "secondary" : "ghost"} size="sm" onClick={() => setMode("project")}>Proyecto</Button><Button variant={mode === "session" ? "secondary" : "ghost"} size="sm" disabled={!safeSession} onClick={() => setMode("session")}>Conversación</Button></div><MemoryEditor key={`${client.baseUrl}:${workspaceId}:${path}`} client={client} workspaceId={workspaceId} path={path} /></div></details>}
    </ProjectDisclosure>
  </div>;
}

function ProjectDisclosure({ collapsible, title, legacyTitle = title, children }: { collapsible: boolean; title: string; legacyTitle?: string; children: ReactNode }) {
  if (!collapsible) return <section>{legacyTitle ? <h2 className="mb-3 text-sm font-medium">{legacyTitle}</h2> : null}{children}</section>;
  return <details className="border-t border-border pt-3"><summary className="cursor-pointer text-sm font-medium">{title}</summary><div className="mt-4">{children}</div></details>;
}

function MemoryEditor({ client, workspaceId, path }: { client: OpenworkServerClient; workspaceId: string; path: string }) {
  const cache = useQueryClient();
  const key = ["comex-memory", client.baseUrl, workspaceId, path];
  const query = useQuery({ queryKey: key, queryFn: async () => {
    try { return await client.readWorkspaceFile(workspaceId, path, { fileScope: "workspace" }); }
    catch (error) { if (error instanceof OpenworkServerError && error.status === 404) return { content: memoryEmpty, updatedAt: 0 }; throw error; }
  }, retry: false, refetchOnWindowFocus: false });
  const draftKey = `comex-draft:${client.baseUrl}:${workspaceId}:${path}`;
  const [cached] = useState(() => readMemoryDraft(draftKey));
  const [draft, setDraft] = useState(cached?.text ?? "");
  const [dirty, setDirty] = useState(Boolean(cached));
  const base = useRef<number | null>(cached?.baseUpdatedAt ?? null);
  const [saving, setSaving] = useState(false);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [conflict, setConflict] = useState<{ content: string; updatedAt: number | null } | null>(null);
  useEffect(() => { if (query.data && !dirty) { setDraft(query.data.content); base.current = query.data.updatedAt ?? null; } }, [query.data, dirty]);
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  const save = async () => {
    if (!query.data || saving) return;
    setSaving(true); setStatus("");
    try {
      const result = await client.writeWorkspaceFile(workspaceId, { path, content: draft, baseUpdatedAt: base.current, fileScope: "workspace" });
      cache.setQueryData(key, { content: draft, updatedAt: result.updatedAt });
      writeMemoryDraft(draftKey, null);
      setDirty(false); setConflict(null); setStatus("Memoria guardada");
    } catch (error) {
      if (error instanceof OpenworkServerError && error.status === 409) {
        try {
          const latest = await client.readWorkspaceFile(workspaceId, path, { fileScope: "workspace" });
          setConflict({ content: latest.content, updatedAt: latest.updatedAt ?? null });
          setStatus("Otra sesión cambió la memoria. Revisa la versión guardada antes de elegir cuál conservar.");
        } catch { setStatus("La memoria cambió y no pude leer la versión actual. Tus notas siguen en el borrador; vuelve a intentar."); }
      } else { setStatus("No pude guardar la memoria. Tus notas siguen en el borrador; revisa la conexión y vuelve a intentar."); }
    }
    finally { setSaving(false); }
  };
  if (query.isLoading) return <Skeleton role="status" aria-label="Leyendo memoria" className="h-64 w-full" />;
  if (query.isError) return <div role="alert"><p className="text-xs text-muted-foreground">No pude leer la memoria del proyecto.</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>Volver a intentar</Button></div>;
  return <div className="space-y-3">
    <Textarea aria-label="Notas de memoria" value={draft} disabled={saving} onChange={event => { setDraft(event.target.value); setDirty(true); setStatus(writeMemoryDraft(draftKey, { text: event.target.value, baseUpdatedAt: base.current }) ? "" : "No pude conservar el borrador local. Guarda antes de cerrar."); }} className="min-h-64 resize-y text-xs leading-6" />
    <div className="flex items-center gap-3"><Button size="sm" disabled={!dirty || saving || Boolean(conflict)} onClick={() => void save()}>{saving ? "Guardando…" : "Guardar memoria"}</Button>{dirty && <span className="text-xs text-muted-foreground">Sin guardar</span>}</div>
    <p role="status" className="text-xs text-muted-foreground">{status}</p>
    {conflict && <div className="space-y-3 border-t border-border pt-3">
      <h3 className="text-xs font-medium">Versión guardada por otra sesión</h3>
      <Textarea aria-label="Memoria guardada por otra sesión" value={conflict.content} readOnly className="min-h-40 text-xs leading-6" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={saving} onClick={() => {
          // Keep our notes in the editable draft; rebasing requires a separate Save.
          base.current = conflict.updatedAt;
          cache.setQueryData(key, conflict);
          writeMemoryDraft(draftKey, { text: draft, baseUpdatedAt: base.current });
          setConflict(null); setStatus("Tus notas se conservan. Guardar memoria reemplazará la versión que acabas de revisar.");
        }}>Conservar mis notas</Button>
        <Button size="sm" disabled={saving} onClick={() => {
          setRecovery(draft); writeMemoryDraft(draftKey, null);
          setDraft(conflict.content); base.current = conflict.updatedAt;
          cache.setQueryData(key, conflict); setDirty(false); setConflict(null);
          // Keep a recovery action instead of silently discarding the draft.
          setStatus("Se muestra la versión guardada. Tus notas anteriores siguen disponibles para recuperar.");
        }}>Usar versión guardada</Button>
      </div>
    </div>}

    {recovery !== null && <Button variant="ghost" size="sm" onClick={() => {
      setDraft(recovery); setDirty(true);
      writeMemoryDraft(draftKey, { text: recovery, baseUpdatedAt: base.current });
      setRecovery(null); setStatus("Notas recuperadas como borrador; todavía no se guardaron.");
    }}>Recuperar mis notas anteriores</Button>}
    <p className="text-xs text-muted-foreground">Se guarda en tu carpeta. Registra decisiones y pendientes; evita claves y datos personales.</p>
  </div>;
}
