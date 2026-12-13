/** @jsxImportSource react */
import { useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  GO_WINDOW_LABELS, goCostForModel, goStateLabel,
  type GoModelCost, type GoSubscriptionSnapshot, type GoUsageMeter,
} from "@/app/lib/go-subscription";
import { useGoSubscription, type GoSelectedModel } from "./use-go-subscription";

const money = (value: number) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 }).format(value);
const when = (value: string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("es-AR") : "—";
};

function Meter({ meter }: { meter: GoUsageMeter }) {
  const limited = meter.status === "rate-limited";
  return <div className="grid gap-1">
    <div className="flex items-center justify-between text-[11px]"><span>{GO_WINDOW_LABELS[meter.window]}</span><span className="tabular-nums">{meter.percent}%{limited ? " · límite alcanzado" : ""}</span></div>
    <div className="h-1.5 rounded bg-muted" role="img" aria-label={`${GO_WINDOW_LABELS[meter.window]}: ${meter.percent}% usado`}>
      <div className={limited ? "h-1.5 rounded bg-destructive" : "h-1.5 rounded bg-primary"} style={{ width: `${meter.percent}%` }} />
    </div>
    <p className="text-xs text-muted-foreground">Se reinicia el {when(meter.resetsAt)}</p>
  </div>;
}

function ModelCost({ model }: { model: GoModelCost }) {
  return <div className="flex items-baseline justify-between gap-2 border-b border-border py-1 last:border-0">
    <span className="min-w-0 truncate" title={model.name}>{model.name}</span>
    <span className="shrink-0 tabular-nums text-muted-foreground">{model.referenceCost !== undefined ? `US$ ${money(model.referenceCost)}` : "Sin tarifa"}</span>
  </div>;
}

/** Presentational half, kept hook-free so it can be rendered and asserted
 *  without a query client. `GoSubscriptionPanel` supplies the live data. */
export function GoSubscriptionView({ snapshot, loading, error, selectedModelId, onRefresh, refreshing }: {
  snapshot?: GoSubscriptionSnapshot;
  loading?: boolean;
  error?: string;
  selectedModelId?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const chosen = goCostForModel(snapshot, selectedModelId);
  const chatModels = (snapshot?.models ?? []).filter(model => model.type === "chat" && model.referenceCost !== undefined)
    .sort((left, right) => (left.referenceCost ?? 0) - (right.referenceCost ?? 0));
  return <div data-testid="go-subscription-view" className="grid gap-3 rounded-lg border border-border bg-muted/10 px-3 py-2.5 text-xs">
    <div className="flex items-center gap-2">
      <p className="min-w-0 flex-1 font-medium">{snapshot ? goStateLabel(snapshot.state) : "Suscripción Go"}</p>
      {onRefresh ? <Button type="button" variant="ghost" size="icon-sm" aria-label="Actualizar datos de Go" title="Actualizar" onClick={onRefresh} disabled={refreshing}><RefreshCw className="size-3.5" /></Button> : null}
    </div>
    {loading && !snapshot ? <p className="text-muted-foreground" role="status">Consultando OpenCode Go…</p> : null}
    {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    {snapshot?.error && !error ? <p className="text-muted-foreground">{snapshot.error}</p> : null}

    {snapshot?.usage.length ? <div className="grid gap-2">
      <p className="font-medium">Consumo de la suscripción</p>
      {snapshot.usage.map(meter => <Meter key={meter.window} meter={meter} />)}
    </div> : null}

    {chosen ? <div className="grid gap-1 border-t border-border pt-2" data-testid="go-selected-model">
      <p className="font-medium">Modelo elegido: {chosen.name}</p>
      <p className="text-muted-foreground">Costo de referencia: US$ {chosen.referenceCost !== undefined ? money(chosen.referenceCost) : "sin tarifa"} ({snapshot?.referenceExample.input.toLocaleString("es-AR")} entrada + {snapshot?.referenceExample.output.toLocaleString("es-AR")} salida)</p>
      <p className="text-muted-foreground">US$ {chosen.inputPrice !== undefined ? money(chosen.inputPrice) : "—"} entrada · US$ {chosen.outputPrice !== undefined ? money(chosen.outputPrice) : "—"} salida · US$ {chosen.cacheReadPrice !== undefined ? money(chosen.cacheReadPrice) : "—"} caché, por millón de tokens</p>
      {chosen.monthlyLimit ? <p className="text-muted-foreground">Uso mensual incluido: US$ {chosen.monthlyLimit.go} (Go) · US$ {chosen.monthlyLimit.goPlus} (Go Plus) · US$ {chosen.monthlyLimit.goTeams} (Go Teams)</p>
        : <p className="text-muted-foreground">Sin cargo de uso en Go (modelo gratuito).</p>}
    </div> : null}

    {chatModels.length ? <details className="border-t border-border pt-2">
      <summary className="cursor-pointer text-muted-foreground">Comparar {chatModels.length} modelos de Go por costo</summary>
      <div className="mt-2 grid gap-0.5">{chatModels.map(model => <ModelCost key={model.id} model={model} />)}</div>
    </details> : null}

    <p className="text-xs leading-snug text-muted-foreground">Datos en vivo de OpenCode Go. El costo de referencia es un ejemplo fijo, no tu factura ni el costo de una tarea real.{snapshot ? ` Consultado el ${when(snapshot.checkedAt)}.` : ""}</p>
  </div>;
}

/** Compact per-model cost shown inside a model's details popover. It shares the
 *  same query key as the picker panel, so TanStack Query deduplicates the fetch. */
export function GoModelCostLine({ option, enabled }: { option: GoSelectedModel; enabled: boolean }) {
  const { snapshot, loading } = useGoSubscription(option, enabled);
  if (!enabled) return null;
  const cost = goCostForModel(snapshot, option.modelID);
  if (loading && !snapshot) return <p className="text-xs text-muted-foreground" role="status">Consultando costos de Go…</p>;
  if (!cost) return null;
  return <p data-testid="go-model-cost" className="text-xs">
    <span className="font-medium">Go en vivo:</span>{" "}
    US$ {cost.referenceCost !== undefined ? money(cost.referenceCost) : "sin tarifa"} de referencia
    {cost.monthlyLimit ? ` · US$ ${cost.monthlyLimit.go}/mes incluidos (Go)` : " · sin cargo de uso"}
    {cost.inputPrice !== undefined ? ` · US$ ${money(cost.inputPrice)}/M entrada, US$ ${money(cost.outputPrice ?? 0)}/M salida` : ""}
  </p>;
}

/** Collapsed by default: no request is made until the person opens it. */
export function GoSubscriptionPanel({ selected }: { selected?: GoSelectedModel }) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { snapshot, loading, isError, refresh } = useGoSubscription(selected, open);
  return <div className="px-2 pb-2">
    <Button type="button" variant="ghost" size="sm" className="h-7 w-full justify-between px-2 text-xs" aria-expanded={open} aria-label={open ? "Ocultar suscripción Go" : "Ver suscripción Go"} onClick={() => setOpen(!open)}>
      <span>Suscripción Go · consumo y costos</span>{open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
    </Button>
    {open ? <GoSubscriptionView
      snapshot={snapshot}
      loading={loading}
      error={isError ? "No se pudo leer la suscripción Go." : undefined}
      selectedModelId={selected?.modelID}
      refreshing={refreshing}
      onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
    /> : null}
  </div>;
}
