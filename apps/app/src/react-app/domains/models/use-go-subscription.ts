import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createOpenworkServerClient } from "@/app/lib/openwork-server";
import { resolveOpenworkConnection } from "@/react-app/shell/openwork-connection";
import type { GoSubscriptionSnapshot } from "@/app/lib/go-subscription";

export interface GoSelectedModel { providerID?: string; modelID?: string }

/** Opt-in: `enabled` is false until the person opens the panel. No polling.
 *  The selected model is part of the query key, so choosing another model
 *  refreshes Go's live model data (the server caches the upstream for 60 s). */
export function useGoSubscription(selected: GoSelectedModel | undefined, enabled: boolean) {
  const queryClient = useQueryClient();
  const connection = useQuery({ queryKey: ["go-subscription-connection"], enabled, staleTime: 15_000, queryFn: resolveOpenworkConnection });
  const client = useMemo(() => connection.data?.normalizedBaseUrl && connection.data.resolvedToken
    ? createOpenworkServerClient({ baseUrl: connection.data.normalizedBaseUrl, token: connection.data.resolvedToken, hostToken: connection.data.resolvedHostToken })
    : null, [connection.data]);
  const queryKey = ["go-subscription", connection.data?.normalizedBaseUrl, selected?.providerID ?? "", selected?.modelID ?? ""];
  const query = useQuery<GoSubscriptionSnapshot>({
    queryKey,
    enabled: enabled && Boolean(client),
    staleTime: 0,
    retry: false,
    queryFn: () => { if (!client) throw new Error("Sin conexión al servidor local"); return client.getGoSubscription(); },
  });
  const refresh = async () => {
    if (!client) return;
    const next = await client.getGoSubscription(true);
    queryClient.setQueryData<GoSubscriptionSnapshot>(queryKey, next);
  };
  return { snapshot: query.data, loading: query.isPending, isError: query.isError, refresh };
}
