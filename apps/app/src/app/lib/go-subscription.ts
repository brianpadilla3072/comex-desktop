/** Mirrors apps/server/src/go-subscription/core.ts. Structurally identical so
 *  the host route and the UI agree without importing server code into the app. */

export type GoWindow = "rolling" | "weekly" | "monthly";
export type GoMeterStatus = "ok" | "rate-limited";
export type GoState = "active" | "no_key" | "invalid_key" | "no_subscription" | "unavailable";

export interface GoUsageMeter {
  window: GoWindow;
  status: GoMeterStatus;
  percent: number;
  resetsAt: string;
}

export interface GoMonthlyLimit { go: number; goPlus: number; goTeams: number }

export interface GoModelCost {
  id: string;
  name: string;
  type: string;
  inputPrice?: number;
  outputPrice?: number;
  cacheReadPrice?: number;
  monthlyLimit?: GoMonthlyLimit | null;
  context?: number;
  referenceCost?: number;
}

export interface GoSubscriptionSnapshot {
  state: GoState;
  checkedAt: string;
  usage: GoUsageMeter[];
  models: GoModelCost[];
  referenceExample: { input: number; output: number };
  error?: string;
}

export const GO_WINDOW_LABELS: Record<GoWindow, string> = {
  rolling: "5 horas",
  weekly: "Semanal",
  monthly: "Mensual",
};

export function goStateLabel(state: GoState): string {
  switch (state) {
    case "active": return "Suscripción Go activa";
    case "no_key": return "Sin clave de Go conectada";
    case "invalid_key": return "Clave de Go inválida";
    case "no_subscription": return "Sin suscripción Go activa";
    default: return "Suscripción Go no disponible";
  }
}

/** The model chosen in the picker, matched against Go's live model ids. */
export function goCostForModel(snapshot: GoSubscriptionSnapshot | undefined, modelId: string | undefined): GoModelCost | undefined {
  if (!snapshot || !modelId) return undefined;
  const needle = modelId.toLowerCase();
  return snapshot.models.find(model => model.id.toLowerCase() === needle)
    ?? snapshot.models.find(model => model.id.toLowerCase() === needle.replace(/^opencode-go\//, ""))
    ?? snapshot.models.find(model => needle.endsWith(`/${model.id.toLowerCase()}`));
}
