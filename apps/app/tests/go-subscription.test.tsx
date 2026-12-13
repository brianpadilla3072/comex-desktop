/** @jsxImportSource react */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GoModelCostLine, GoSubscriptionView } from "../src/react-app/domains/models/go-subscription-panel";
import { goCostForModel, goStateLabel, type GoSubscriptionSnapshot } from "../src/app/lib/go-subscription";

const snapshot: GoSubscriptionSnapshot = {
  state: "active",
  checkedAt: "2026-12-08T12:00:00.000Z",
  usage: [
    { window: "rolling", status: "ok", percent: 30, resetsAt: "2026-12-08T17:00:00.000Z" },
    { window: "weekly", status: "rate-limited", percent: 100, resetsAt: "2026-12-14T00:00:00.000Z" },
    { window: "monthly", status: "ok", percent: 50, resetsAt: "2027-01-01T00:00:00.000Z" },
  ],
  models: [
    { id: "hy4", name: "Hy4", type: "chat", inputPrice: 0.834, outputPrice: 2.501, cacheReadPrice: 0.042, monthlyLimit: { go: 60, goPlus: 240, goTeams: 65 }, referenceCost: 1.45925 },
    { id: "hy4-flash", name: "Hy4 flash", type: "chat", inputPrice: 0.07, outputPrice: 0.281, referenceCost: 0.14025 },
  ],
  referenceExample: { input: 1_000_000, output: 250_000 },
};

test("la vista muestra los medidores, el modelo elegido y el costo por modelo", () => {
  const markup = renderToStaticMarkup(<GoSubscriptionView snapshot={snapshot} selectedModelId="opencode-go/hy4" />);
  expect(markup).toContain("Suscripción Go activa");
  expect(markup).toContain("5 horas");
  expect(markup).toContain("Semanal");
  expect(markup).toContain("Mensual");
  expect(markup).toContain("límite alcanzado");
  expect(markup).toContain("Modelo elegido: Hy4");
  expect(markup).toContain("US$ 1,4593");
  expect(markup).toContain("US$ 60 (Go)");
  expect(markup).toContain("Comparar 2 modelos de Go por costo");
  expect(markup).toContain("no tu factura");
});

test("el modelo elegido se resuelve aunque llegue con el prefijo del proveedor", () => {
  expect(goCostForModel(snapshot, "opencode-go/hy4")?.id).toBe("hy4");
  expect(goCostForModel(snapshot, "hy4-flash")?.id).toBe("hy4-flash");
  expect(goCostForModel(snapshot, undefined)).toBeUndefined();
  expect(goCostForModel(undefined, "hy4")).toBeUndefined();
});

test("la ficha del modelo consulta el costo Go sólo cuando está abierta", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (element: React.ReactNode) => renderToStaticMarkup(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  const option = { providerID: "opencode-go", modelID: "hy4" };
  expect(wrap(<GoModelCostLine option={option} enabled={false} />)).toBe("");
  expect(wrap(<GoModelCostLine option={option} enabled />)).toContain("Consultando costos de Go");
});

test("estados sin clave o sin suscripción se explican en la interfaz", () => {
  expect(goStateLabel("no_key")).toContain("clave");
  expect(goStateLabel("no_subscription")).toContain("suscripción");
  const empty = renderToStaticMarkup(<GoSubscriptionView snapshot={{ ...snapshot, state: "no_subscription", usage: [], models: [], error: "No hay una suscripción Go activa para esta clave." }} />);
  expect(empty).toContain("Sin suscripción Go activa");
  expect(empty).toContain("No hay una suscripción Go activa");
  expect(empty).not.toContain("data-testid=\"go-selected-model\"");
});
