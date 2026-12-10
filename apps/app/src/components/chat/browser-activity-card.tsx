/** @jsxImportSource react */
/**
 * Live browser activity card, inline in the transcript (the Codex pattern):
 * while the agent works in the built-in browser and that tab is not on
 * screen, the turn shows a small card with the current step and a live
 * thumbnail of the page. When the page needs the person, the card turns
 * dark with the reason and a button that brings the browser forward.
 * Clicking anywhere on the running card also focuses the tab.
 */
import * as React from "react";
import { ArrowRight, Globe } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  useBrowserPresentationStore,
} from "@/react-app/domains/session/panel/browser-presentation-store";
import {
  browserNeedsIntervention,
  browserOperationLabel,
} from "@/react-app/domains/session/panel/browser-status";
import {
  usePanelTabStore,
  type BrowserPanelTab,
  type PanelTab,
} from "@/react-app/domains/session/panel/panel-tab-store";
import { BrowserTabIcon } from "@/react-app/domains/session/panel/side-panel";
import { useSelectTab } from "@/react-app/domains/session/panel/use-side-panel-tabs";
import { getElectronBrowser } from "@/react-app/domains/session/panel/utils";
import { getSidePanelSessionKey } from "@/react-app/domains/session/panel/side-panel-session";
import { useUiStateStore } from "@/react-app/shell/ui-state-store";

const EMPTY_TABS: PanelTab[] = [];
const THUMBNAIL_POLL_MS = 5000;

/** Last frame per tab, so a remounted card shows it instantly instead of flashing the placeholder. */
const thumbnailCache = new Map<string, string>();
export function cacheThumbnail(tabId: string, data: string) {
  thumbnailCache.set(tabId, data);
  if (thumbnailCache.size > 8) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest) thumbnailCache.delete(oldest);
  }
}

/** Drops frames of tabs that no longer exist; called with the live tab ids. Exported for tests. */
export function pruneThumbnailCache(liveTabIds: ReadonlySet<string>) {
  for (const tabId of thumbnailCache.keys()) {
    if (!liveTabIds.has(tabId)) thumbnailCache.delete(tabId);
  }
}
export function thumbnailCacheSizeForTests() {
  return thumbnailCache.size;
}

/**
 * The tab most recently seen running or needing intervention, across
 * mounts. A stale tab parked in a failure state must not hijack the card
 * from the tab the agent is actually working in now.
 */
let lastActiveBrowserTabId: string | null = null;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function BrowserActivityCard({ sessionId, live = false }: { sessionId: string; live?: boolean }) {
  const tabs = usePanelTabStore((state) => state.sessions[sessionId]?.tabs ?? EMPTY_TABS);
  const activeTabId = usePanelTabStore((state) => state.sessions[sessionId]?.activeTabId ?? null);
  const presentationMode = useBrowserPresentationStore((state) => state.sessions[sessionId]?.mode ?? "hidden");
  const sidePanelItem = useUiStateStore((state) => state.sidePanelState[getSidePanelSessionKey(sessionId)] ?? null);
  const selectTab = useSelectTab();

  const browserTabs = tabs.filter((tab): tab is BrowserPanelTab => tab.type === "browser");

  // Closed tabs leave no frame behind: prune their cached thumbnails.
  const browserTabIdsKey = browserTabs.map((tab) => tab.id).join("\n");
  React.useEffect(() => {
    pruneThumbnailCache(new Set(browserTabIdsKey ? browserTabIdsKey.split("\n") : []));
  }, [browserTabIdsKey]);
  const runningTab = browserTabs.find((tab) => tab.browserTask?.status === "running") ?? null;
  const interventionTabs = browserTabs.filter((tab) => browserNeedsIntervention(tab));
  // While the turn is live the card stays with the session's browser tab
  // (preferring the active one), so the last frame remains visible between
  // operations instead of flashing only while a task reports "running".
  const liveTab = live
    ? (browserTabs.find((tab) => tab.id === activeTabId) ?? browserTabs[0] ?? null)
    : null;
  const interventionCandidate = interventionTabs.find((tab) => tab.id === lastActiveBrowserTabId)
    ?? (liveTab && interventionTabs.some((tab) => tab.id === liveTab.id) ? liveTab : null)
    ?? (!liveTab ? (interventionTabs[0] ?? null) : null);
  const initialTabId = runningTab?.id
    ?? interventionCandidate?.id
    ?? liveTab?.id
    ?? browserTabs.find((tab) => tab.id === activeTabId)?.id
    ?? browserTabs[0]?.id
    ?? null;
  const [thumbnail, setThumbnail] = React.useState<{ tabId: string; data: string } | null>(() => {
    const data = initialTabId ? thumbnailCache.get(initialTabId) : undefined;
    return data && initialTabId ? { tabId: initialTabId, data } : null;
  });
  const thumbnailRef = React.useRef<string | null>(thumbnail?.data ?? null);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const cardVisibleRef = React.useRef(true);
  const captureInFlightRef = React.useRef(false);

  // (Visibility observer is attached below, once the card actually renders.)
  const cachedTab = thumbnail ? (browserTabs.find((tab) => tab.id === thumbnail.tabId) ?? null) : null;
  const candidate = runningTab ?? interventionCandidate ?? liveTab ?? cachedTab;
  const needsPerson = candidate ? browserNeedsIntervention(candidate) : false;

  React.useEffect(() => {
    const active = runningTab ?? interventionTabs.find((tab) => tab.id === lastActiveBrowserTabId) ?? interventionTabs[0] ?? null;
    if (active) lastActiveBrowserTabId = active.id;
  }, [runningTab, interventionTabs]);
  // On screen means the page is actually shown: its own window/fullscreen,
  // or docked with the side panel open on it. Presentation mode alone stays
  // "side" after the person closes the panel, which must not hide the card.
  const tabVisible = Boolean(candidate && activeTabId === candidate.id && (
    presentationMode === "floating"
    || presentationMode === "fullscreen"
    || (presentationMode === "side" && sidePanelItem === "panel")
  ));
  const hasCard = Boolean(candidate && !tabVisible);

  // Don't capture frames nobody can see: only poll while the card is on screen.
  React.useEffect(() => {
    const node = cardRef.current;
    cardVisibleRef.current = true;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      cardVisibleRef.current = entries.some((entry) => entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasCard]);

  // Capture is driven by tab changes (URL/operation/status arrive through
  // the panel store on every browser state event); the interval is only a
  // safety net for in-page changes that publish neither.
  const candidateId = candidate?.id ?? null;
  const candidateStatus = candidate?.browserTask?.status ?? null;
  const candidateOperation = candidate?.browserTask?.operation ?? null;
  const candidateUrl = candidate?.url ?? null;
  const shouldPoll = Boolean(candidate && (live || needsPerson || candidateStatus === "running"));
  React.useEffect(() => {
    if (!candidateId || tabVisible) return;
    let cancelled = false;
    const tick = async () => {
      if (document.hidden || !cardVisibleRef.current || captureInFlightRef.current) return;
      const capture = getElectronBrowser()?.captureThumbnail;
      if (!capture) return;
      captureInFlightRef.current = true;
      try {
        const data = await capture(candidateId);
        if (cancelled || !data || thumbnailRef.current === data) return;
        thumbnailRef.current = data;
        cacheThumbnail(candidateId, data);
        setThumbnail({ tabId: candidateId, data });
      } catch {
        // The placeholder stays until a frame lands.
      } finally {
        captureInFlightRef.current = false;
      }
    };
    void tick();
    if (!shouldPoll) return;
    const timer = window.setInterval(() => { void tick(); }, THUMBNAIL_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [candidateId, candidateStatus, candidateOperation, candidateUrl, tabVisible, shouldPoll]);

  if (!candidate || tabVisible) return null;

  const tab = candidate;
  const thumbnailData = thumbnail && thumbnail.tabId === tab.id ? thumbnail.data : null;
  const operationLabel = browserOperationLabel(tab.browserTask?.operation);
  const focusTab = () => {
    selectTab(sessionId, tab.id);
    useBrowserPresentationStore.getState().setMode(sessionId, "side", "side");
    useUiStateStore.getState().setSidePanelState(getSidePanelSessionKey(sessionId), "panel");
  };

  if (needsPerson) {
    return (
      <div ref={cardRef} className="mx-auto flex w-full max-w-3xl flex-col px-2 md:px-10" data-testid="browser-activity-card" data-attention="true">
        <div className="flex max-w-sm flex-col gap-2 rounded-xl border border-white/10 bg-black p-3 text-white shadow-lg">
          <div className="flex items-center gap-2 text-sm font-medium">
            <BrowserTabIcon tab={tab} />
            <span className="min-w-0 flex-1 truncate">{operationLabel ?? t("session_ui.browser_status_needs_you")}</span>
            <span className="size-2 shrink-0 rounded-full bg-amber-400" aria-hidden />
          </div>
          <button
            type="button"
            onClick={focusTab}
            aria-label={tab.label}
            className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-white/15 text-white/60 transition-opacity hover:opacity-90"
          >
            {thumbnailData ? (
              <img src={thumbnailData} alt={tab.label} className="h-full w-full object-cover object-top" />
            ) : (
              <span className="flex flex-col items-center gap-1 px-3 text-center">
                <Globe className="size-5" aria-hidden />
                <span className="max-w-full truncate text-xs">{hostOf(tab.url)}</span>
              </span>
            )}
          </button>
          <p className="text-xs leading-5 text-white/70">
            {t("chat_ui.browser_needs_you_desc")}
          </p>
          <p className="truncate text-xs text-white/50" title={tab.url}>
            {tab.label} · {hostOf(tab.url)}
          </p>
          <Button
            type="button"
            size="sm"
            className="mt-1 w-fit bg-white text-black hover:bg-white/85"
            onClick={focusTab}
          >
            {t("chat_ui.go_to_browser")}
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={cardRef} className="mx-auto flex w-full max-w-3xl flex-col px-2 md:px-10" data-testid="browser-activity-card">
      <div className="flex max-w-sm flex-col gap-2 rounded-xl border border-border bg-muted/40 p-2 shadow-sm">
        <button
          type="button"
          onClick={focusTab}
          className="flex items-center gap-2 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-accent"
          title={tab.url}
        >
          <BrowserTabIcon tab={tab} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full bg-emerald-500",
                  tab.browserTask?.status === "running" && "animate-pulse",
                )}
                aria-hidden
              />
              <span className="truncate">{operationLabel ?? tab.label}</span>
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {t("chat_ui.browser_integrated_subtitle")}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={focusTab}
          aria-label={operationLabel ?? tab.label}
          className={cn(
            "flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-border/70 bg-background/60 text-muted-foreground transition-opacity hover:opacity-90",
          )}
        >
          {thumbnailData ? (
            <img src={thumbnailData} alt={tab.label} className="h-full w-full object-cover object-top" />
          ) : (
            <span className="flex flex-col items-center gap-1 px-3 text-center">
              <Globe className="size-5" aria-hidden />
              <span className="max-w-full truncate text-xs">{hostOf(tab.url)}</span>
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
