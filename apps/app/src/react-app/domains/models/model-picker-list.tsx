import { t } from "@/i18n";
import { prioritizeAssessedModels } from "./model-guide-order";
import { useModelGuide } from "./use-model-guide";
import { guideOffering, guideBillingLabel, ModelGuideDetails } from "./model-guide-details";
import { useComexWorkspaceEnabled, useComexModelGuideEnabled } from "@/react-app/domains/cloud/desktop-config-provider";
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Building, Check, Cloud, Laptop, Lock, Pin, PinOff, Sparkles } from "lucide-react";
import type { ModelOption, ModelRef } from "@/app/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionContextMenu } from "@/components/ui/action-context-menu";
import { OpenWorkMark, ProviderIcon } from "@/react-app/design-system/provider-icon";
import { GoSubscriptionPanel } from "./go-subscription-panel";
import { AutoPickerRecovery, useObservedAutoAccessSnapshot } from "@/react-app/domains/cloud/auto-access-ui";
import { autoNotOffered, autoPickerCopy, autoQuietlyUnavailable, freeAutoSwitchedOff, type AutoPickerState } from "@/app/lib/inference-access";
import type { MenuAction } from "@/components/ui/action-menu-model";
import { Command, CommandCollection, CommandGroup, CommandGroupLabel, CommandHeader, CommandInput, CommandItem, CommandList, CommandPanel } from "@/components/ui/command";
import { AUTO_ROUTER_GROUP, fixedModelTitle, immutableModelPin, isAutoModel, isAutoRouterModel, isPinModelShortcut, markExplicitModelChoice, modelGroups, modelMakerId, modelSource, modelGroupLabel, modelSourceLabel, modelStateLabel, modelSubtitle, modelTitle, orderedModelPins, retainedModelCopy, withAutoDefaultPin, MODEL_GROUP_IDS, type ModelGroup, type ModelPickerCatalogState, type RetainedModelSelection } from "./model-catalog";
import { modelRefKey, useModelCollectionsStore } from "@/react-app/domains/session/models/model-collections-store";
import { PickerNotice } from "./picker-notice";
import { resolveSearchIntent, searchIntentSummary, searchIntentTag, searchModels } from "./model-search";
import { useModelShortcutsStore } from "@/react-app/domains/shortcuts/model-shortcuts-store";
import { useDesktopFeature } from "@/react-app/domains/session/status/use-desktop-feature";
import { formatChord, resolveShortcutOs } from "@/react-app/domains/shortcuts/shortcut-keys";

export function ModelSourceIcon({ model }: { model: ModelRef & { source?: ModelOption["source"] } }) {
  const source = modelSource(model);
  const Icon = source === "gateway" ? Cloud : source === "organization" ? Building : Laptop;
  return <Icon role="img" aria-label={modelSourceLabel(source)} className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />;
}

function ProviderMark({ model, description, retained = false, plainFreeModel = false }: { model: ModelRef & { title?: string }; description?: string; retained?: boolean; plainFreeModel?: boolean }) {
  // The maker's logo when the name says who made it; the provider is named in text beside it.
  const maker = retained ? null : modelMakerId(model);
  return <div data-slot="model-provider-mark" className="flex size-4 shrink-0 items-center justify-center">
    {isAutoModel(model) && !plainFreeModel ? <OpenWorkMark className="size-4 text-dls-accent dark:text-foreground" />
      : isAutoRouterModel(model) ? <Sparkles aria-hidden="true" strokeWidth={1.5} className="size-4 text-dls-accent dark:text-foreground" />
      : <ProviderIcon providerId={maker ?? (retained ? undefined : model.providerID)} providerName={maker ? undefined : description} size={16} />}
  </div>;
}

/** Search results, ranked in one unlabeled list. */
const SEARCH_GROUP = MODEL_GROUP_IDS.search;
/** Groups shown without a label: search results, and Smart Routers, which name themselves. */
const UNLABELED_GROUPS = new Set([SEARCH_GROUP, AUTO_ROUTER_GROUP]);
/** Groups that list several providers' models together; rows there name their provider. */
const MIXED_GROUPS = new Set<string>([MODEL_GROUP_IDS.pinned, MODEL_GROUP_IDS.recent, MODEL_GROUP_IDS.openwork, MODEL_GROUP_IDS.free, SEARCH_GROUP]);

function ModelLoadingRows({ rows = 3, label = t("models_ui.loading_models"), still = false }: { rows?: number; label?: string; still?: boolean }) {
  // `still`: the rest of the list did not load; placeholders hold its place without suggesting it is loading.
  return <div role="status" aria-label={label} data-testid={still ? "model-catalog-unloaded" : "model-catalog-loading"} className={still ? "px-2 pb-2 [&_[data-slot=skeleton]]:animate-none [&_[data-slot=skeleton]]:bg-gray-4" : "px-2 pb-2"}>
    {Array.from({ length: rows }, (_, index) => index).map((index) => <div key={index} className="flex h-9 items-center gap-2.5 px-2"><Skeleton className="size-4 rounded" /><Skeleton className={`h-2.5 rounded ${index % 2 ? "w-28" : "w-36"}`} /></div>)}
  </div>;
}

export type ModelPickerListProps = {
  options: readonly ModelOption[];
  current: ModelRef;
  query: string;
  onQueryChange: (value: string) => void;
  /** `behavior.variant` is set when the search named options such as "fast" or "high" that this model offers. */
  onSelect: (option: ModelOption, behavior?: { variant: string | null }) => void;
  focusAlternative?: boolean;
  footer?: ReactNode;
  /** Shown before the search field, e.g. the command palette's back button. */
  leading?: ReactNode;
  searchInputRef?: Ref<HTMLInputElement>;
  autoFocusSearch?: boolean;
  catalogState?: ModelPickerCatalogState;
  retainedSelection?: RetainedModelSelection;
  onConnectProvider?: () => void;
  onOpenProviderSettings?: () => void;
  onSetWorkspaceDefault?: (model: ModelRef, variant?: string | null) => void | boolean | Promise<void | boolean>;
  /** Effort currently applied to `current`; kept when that model becomes the workspace default. */
  currentBehaviorValue?: string | null;
  openWorkModelsSyncing?: boolean;
  onReloadWorkspace?: () => void | Promise<unknown>;
  onRetryAuto?: () => void | Promise<unknown>;
};

type AutoRowState = { model: ModelRef; state: AutoPickerState; code?: string | null; resetsAt?: string | null };
export function ModelPickerList(props: ModelPickerListProps) {
  return isAutoModel(props.current) || props.options.some(isAutoModel) || props.openWorkModelsSyncing
    ? <AutoStatusModelPickerList {...props} /> : <ModelPickerRows {...props} />;
}

function AutoStatusModelPickerList(props: ModelPickerListProps) {
  const snapshot = useObservedAutoAccessSnapshot();
  const status = snapshot?.data;
  const availableAuto = props.options.find(isAutoModel);
  const auto = isAutoModel(props.current) ? props.current : availableAuto;
  const matches = auto && status && modelRefKey(auto) === modelRefKey(status);
  const state: AutoPickerState = props.openWorkModelsSyncing ? "sync" : snapshot?.status === "error" ? "unavailable" : matches ? (autoQuietlyUnavailable(status) ? "ready" : autoNotOffered(status) ? "not_offered" : status.state) : "ready";
  const switchedOff = freeAutoSwitchedOff(status);
  const blockedByPolicy = props.retainedSelection !== undefined && props.retainedSelection.reason !== "unavailable" && isAutoModel(props.current);
  // `plainFreeModel`: the free model is a row like any other. Its limit is not checked here; a send that hits it
  // is refused and the chat says so (autoWallCopy), the same way any provider's error is shown.
  const plainFreeModel = useDesktopFeature("plainFreeModel");
  return <ModelPickerRows {...props} plainFreeModel={plainFreeModel} retainedSelection={switchedOff && isAutoModel(props.current) ? undefined : props.retainedSelection} options={withAutoDefaultPin(switchedOff ? props.options.filter((option) => !isAutoModel(option)) : props.options, status)} openWorkModelsSyncing={!switchedOff && !blockedByPolicy && props.openWorkModelsSyncing} autoRow={!plainFreeModel && !switchedOff && !blockedByPolicy && auto ? { model: auto, state, code: status?.code, resetsAt: status?.allowance?.resetsAt } : undefined} />;
}

/** Context-menu rows show the chord that triggers the same command (DESIGN S6). */
function menuChord(label: string, chord: string) {
  return <><span className="min-w-0 flex-1">{label}</span><kbd className="ml-4 font-sans text-xs text-muted-foreground">{chord}</kbd></>;
}

function ModelPickerRows({ options: originalOptions, current, query, onQueryChange, onSelect, focusAlternative = false, footer, leading, searchInputRef, autoFocusSearch = true,
  catalogState, retainedSelection, onConnectProvider, onOpenProviderSettings, onSetWorkspaceDefault, currentBehaviorValue, openWorkModelsSyncing, onReloadWorkspace, onRetryAuto, autoRow, plainFreeModel = false,
}: ModelPickerListProps & { autoRow?: AutoRowState; plainFreeModel?: boolean }) {
  const freeFirst = useComexWorkspaceEnabled();
  const guideEnabled = useComexModelGuideEnabled();
  const guide = useModelGuide(originalOptions, guideEnabled);
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideError, setGuideError] = useState(false);
  const [guideDetailsKey, setGuideDetailsKey] = useState<string | null>(null);
  // Closing a popup can reveal another trigger under the pointer. Wait for the next deliberate hover.
  const guideHoverBlockedUntil = useRef(0);
  const options = useMemo(() => guideEnabled ? originalOptions.map(option => {
    const offering = guideOffering(option, guide.snapshot);
    return option.providerID === "opencode-go" || offering.provider?.billing === "subscription" ? { ...option, isFree: false } : option;
  }) : originalOptions, [originalOptions, guideEnabled, guide.snapshot]);
  const display = { plainFreeModel };
  const favorites = useModelCollectionsStore((state) => state.favorites);
  const recent = useModelCollectionsStore((state) => state.recent);
  // A model bound to a saved shortcut in Settings shows its key on the row.
  const modelShortcuts = useModelShortcutsStore((state) => state.shortcuts);
  const shortcutLabels = useMemo(() => {
    const os = resolveShortcutOs(undefined, typeof navigator === "undefined" ? "" : navigator.platform);
    return new Map(modelShortcuts.map((shortcut) => [modelRefKey({ providerID: shortcut.action.providerID, modelID: shortcut.action.modelID }), formatChord(shortcut.keys, os)]));
  }, [modelShortcuts]);
  // Searching ranks every model in one list (best first); browsing keeps the groups.
  const searching = query.trim().length > 0;
  const search = useMemo(() => searching ? searchModels(options, query) : null, [searching, options, query]);
  const baseGroups: ModelGroup[] = search
    ? search.matches.length ? [{ value: SEARCH_GROUP, items: search.matches.map((match) => match.option) }] : []
    : modelGroups(options, favorites, recent, query, freeFirst);
  const groups = guideEnabled && !search ? prioritizeAssessedModels(baseGroups, guide.snapshot) : baseGroups;
  const guideRatedCount = options.filter(option => guideOffering(option, guide.snapshot).model?.reasoning).length;
  const guideEstimatedCount = options.filter(option => { const model = guideOffering(option, guide.snapshot).model; return !model?.reasoning && model?.reasoningEstimate; }).length;
  const providerMiss = search?.provider && !search.provider.found ? search.provider : undefined;
  const pins = orderedModelPins(options, favorites);
  const pinned = new Set(pins.map(modelRefKey));
  const root = useRef<HTMLDivElement>(null);
  const [highlighted, setHighlighted] = useState<ModelOption | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const blockedAuto = (option: ModelRef) => autoRow?.state !== undefined && autoRow.state !== "ready" && modelRefKey(option) === modelRefKey(autoRow.model);
  const canSelect = (option: ModelOption) => !option.disabled && !blockedAuto(option) && options.some((item) => modelRefKey(item) === modelRefKey(option) && !item.disabled);
  // Options typed in the search ("fast", "high") come along; a model that lacks one is still chosen.
  const select = (option: ModelOption) => {
    if (!canSelect(option)) return;
    const variant = search ? resolveSearchIntent(option, search.intent).variant : undefined;
    onSelect(option, variant === undefined ? undefined : { variant });
  };
  const alternative = pins.find((option) => !isAutoModel(option) && modelRefKey(option) !== modelRefKey(current))
    ?? options.find((option) => !option.disabled && !isAutoModel(option) && modelRefKey(option) !== modelRefKey(current));
  const alternativeKey = alternative ? modelRefKey(alternative) : undefined;
  useEffect(() => {
    if (!focusAlternative) return;
    const frame = requestAnimationFrame(() => {
      const row = [...(root.current?.querySelectorAll<HTMLElement>("[data-model-key]") ?? [])].find((item) => item.dataset.modelKey === alternativeKey);
      const target = row ?? root.current?.querySelector<HTMLInputElement>(`[aria-label="${t("models.search_all_aria")}"]`);
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusAlternative, alternativeKey]);
  const clearSearch = () => {
    onQueryChange("");
    root.current?.querySelector<HTMLInputElement>(`[aria-label="${t("models.search_all_aria")}"]`)?.focus({ preventScroll: true });
  };
  const retry = async () => {
    if (!catalogState?.onRetry || retryBusy) return;
    setRetryBusy(true); setRetryFailed(false);
    try { await catalogState.onRetry(); } catch { setRetryFailed(true); } finally { setRetryBusy(false); }
  };
  const toggle = (option: ModelOption) => {
    if (!immutableModelPin(option) && canSelect(option)) useModelCollectionsStore.getState().toggleFavorite(option);
  };
  const hasOptions = options.some((option) => !option.disabled);
  const loading = catalogState?.state === "loading";
  const failed = catalogState?.state === "error" || retryFailed;
  const empty = !loading && !hasOptions && !query.trim() && !failed;
  const retained = retainedSelection && modelRefKey(retainedSelection.model) === modelRefKey(current)
    && !options.some((option) => modelRefKey(option) === modelRefKey(current) && !option.disabled) ? retainedSelection : undefined;
  const retainedCopy = retained ? retainedModelCopy(retained.reason) : null;
  const retainedName = retained ? (fixedModelTitle(retained.model, display) ?? (retained.title ? modelTitle({ ...retained.model, title: retained.title, description: retained.description }, display) : t("secondary_ui.models.saved_model"))) : "";
  const retainedVisible = retained && (!query.trim() || `${retainedName} ${retained.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const retainedState = retained && isAutoModel(retained.model) && autoRow && autoRow.state !== "ready" ? autoPickerCopy(autoRow.state, false, undefined, autoRow.code, autoRow.resetsAt).subtitle : retainedCopy?.subtitle;
  const retainedSubtitle = [retained && !isAutoModel(retained.model) ? retained.description?.trim() : null, retainedState].filter(Boolean).join(" · ");
  // A saved model that was pinned stays where the person pinned it, at the top of Pinned.
  const retainedPinned = Boolean(retained && favorites.some((favorite) => modelRefKey(favorite) === modelRefKey(retained.model)));
  const retainedLabel = modelGroupLabel(retainedPinned ? MODEL_GROUP_IDS.pinned : MODEL_GROUP_IDS.saved);
  const mergedGroup = retainedVisible && retainedPinned && groups[0]?.value === MODEL_GROUP_IDS.pinned ? MODEL_GROUP_IDS.pinned : null;
  const verifiedDate = catalogState?.lastVerifiedAt ? new Date(catalogState.lastVerifiedAt) : null;
  const verified = verifiedDate && Number.isFinite(verifiedDate.valueOf()) ? verifiedDate : null;
  return <div ref={root} className="flex min-h-0 flex-1 flex-col" onKeyDownCapture={(event) => {
    if (!isPinModelShortcut(event) || event.repeat) return;
    const focusedRow = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-model-key]") : null;
    const row = focusedRow ?? root.current?.querySelector<HTMLElement>("[data-model-key][data-highlighted]");
    const option = options.find((item) => modelRefKey(item) === row?.dataset.modelKey) ?? highlighted;
    if (!option) return;
    event.preventDefault(); event.stopPropagation(); toggle(option);
  }}>
    <Command items={groups} filter={null} value={query} onValueChange={onQueryChange}>
      <CommandHeader className={leading ? "flex items-center gap-0" : undefined}>{leading}<CommandInput ref={searchInputRef} autoFocus={autoFocusSearch} aria-label={t("models.search_all_aria")} placeholder={t("models.search_short")} className="h-8 text-base sm:text-base md:text-base lg:text-sm" /></CommandHeader>
      {/* The list sizes to its rows so placeholders after it stay in view; this panel does the scrolling. */}
      <CommandPanel className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-width:thin] [&>[data-slot=scroll-area]]:h-auto">
        <GoSubscriptionPanel selected={{ providerID: current.providerID, modelID: current.modelID }} />
        {retainedVisible ? <div data-testid="retained-selected-model" aria-disabled="true" aria-label={t("secondary_ui.models.retained_aria", { name: retainedName, subtitle: retainedSubtitle })} className="px-2 pt-2">
          <p className="flex h-7 items-center px-2 text-xs text-muted-foreground">{retainedLabel}</p>
          <div className="flex min-h-11 items-center gap-2 rounded-md px-2 py-1 text-sm opacity-55">
            <ProviderMark model={retained.model} description={retained.description} retained />
            <span className="min-w-0 flex-1 leading-[18px]"><span className="block truncate font-medium">{retainedName}</span><span className="block text-muted-foreground">{retainedSubtitle}</span></span>
            <span className="flex size-4 shrink-0 items-center justify-center">{retained.reason === "policy" ? <Lock aria-label={t("secondary_ui.models.blocked")} strokeWidth={1.5} className="size-4" /> : <Check aria-hidden="true" className="size-4" />}</span>
          </div>
        </div> : null}
        {loading && !hasOptions ? <ModelLoadingRows /> : null}
        {search && groups.length > 0 && (providerMiss || searchIntentSummary(search.intent)) ? <p role="status" data-testid="model-search-provider-miss" className="px-4 pb-1 pt-3 text-xs text-muted-foreground">
          {[providerMiss ? (search.modelWords.length ? t("models_ui.no_words_on_provider", { words: search.modelWords.join(" "), provider: providerMiss.label }) : t("models_ui.provider_has_no_models", { provider: providerMiss.label })) : null,
            searchIntentSummary(search.intent)].filter(Boolean).join(" ")}
        </p> : null}
        {!loading && groups.length === 0 && query.trim() ? <div role="status" className="flex flex-col items-center gap-1 px-4 py-7 text-center text-sm">
          <p>{t("model_picker.no_match", { query: query.trim() })}</p><p className="text-muted-foreground">{providerMiss ? t("model_picker.provider_not_connected", { provider: providerMiss.label }) : t("model_picker.no_match_hint")}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={clearSearch}>{t("models_ui.clear_search")}</Button>
        </div> : null}
        {empty ? <div role="status" className="flex flex-col items-center gap-1 px-4 py-7 text-center text-sm" data-testid="model-catalog-empty">
          <p>{t("models_ui.no_models_yet")}</p><p className="text-muted-foreground">{onConnectProvider ? <>{t("models_ui.connect_or_turn_free_on")} {onOpenProviderSettings ? <button type="button" className="text-foreground underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none" onClick={onOpenProviderSettings}>{t("models_ui.ai_providers")}</button> : t("models_ui.ai_providers")}.</> : t("models_ui.org_manages_models")}</p>
        </div> : null}
        <CommandList>
          {(group: ModelGroup) => <CommandGroup key={group.value} items={group.items}>
            {group.value === mergedGroup || UNLABELED_GROUPS.has(group.value) ? null : <CommandGroupLabel className="flex min-h-7 items-center">{modelGroupLabel(group.value)}</CommandGroupLabel>}
            <CommandCollection>{(option: ModelOption) => {
              const key = modelRefKey(option);
              const name = modelTitle(option, display);
              const fixed = immutableModelPin(option);
              const active = modelRefKey(current) === key;
              const autoState = autoRow && modelRefKey(autoRow.model) === key ? autoRow.state : undefined;
              const blocked = !canSelect(option);
              const subtitle = autoState ? autoPickerCopy(autoState, false, undefined, autoRow?.code, autoRow?.resetsAt).subtitle : active && failed ? `${modelSubtitle(option, false, display)}${modelSubtitle(option, false, display) ? " · " : ""}${t("models_ui.availability_not_verified_inline")}` : modelSubtitle(option, false, display);
              // The name always wins the row. One quiet line under it carries where the model
              // comes from (only where a group mixes providers) and what is true about it now.
              const baseMeta = autoState || (isAutoModel(option) && !plainFreeModel) || isAutoRouterModel(option) ? subtitle
                : [MIXED_GROUPS.has(group.value) ? option.description?.trim() : null, modelStateLabel(option),
                  active && failed ? t("models_ui.availability_not_verified") : null].filter(Boolean).join(" · ");
              const offering = guideEnabled ? guideOffering(option, guide.snapshot) : undefined;
              const meta = guideEnabled ? [baseMeta, guideBillingLabel(option.providerID, offering?.provider, offering?.observation, offering?.model)].filter(Boolean).join(" · ") : baseMeta;
              // Options typed in the search show only where they apply; the line above the list says the rest.
              const applies = search ? searchIntentTag(option, search.intent) : null;
              const pinLabel = pinned.has(key) ? t("models_ui.unpin") : t("models_ui.pin_to_top");
              const actions: MenuAction[] = [
                { type: "item", id: "pin", label: fixed ? t("models_ui.pinned_by_org") : pinLabel, webContent: fixed ? undefined : menuChord(pinLabel, "⇧P"), disabled: fixed || blocked, onSelect: () => toggle(option) },
                { type: "item", id: "default", label: t("models_ui.set_workspace_default"), disabled: !onSetWorkspaceDefault || blocked, onSelect: async () => { if (canSelect(option) && onSetWorkspaceDefault) { const saved = await onSetWorkspaceDefault(option, active ? currentBehaviorValue ?? null : null); if (saved !== false) markExplicitModelChoice(); } } },
                { type: "item", id: "select", label: t("models_ui.switch_to_model"), webContent: menuChord(t("models_ui.switch_to_model"), "⏎"), disabled: blocked, onSelect: () => select(option) },
                { type: "item", id: "copy", label: t("models_ui.copy_model_id"), onSelect: () => navigator.clipboard.writeText(`${option.providerID}/${option.modelID}`) },
              ];
              return <ActionContextMenu key={key} actions={actions} render={<CommandItem
                value={`${group.value}:${key} ${name} ${subtitle}`} disabled={blocked}
                data-model-key={key} data-checked={active} data-testid={`model-option-${option.providerID}-${option.modelID}`}
                aria-label={`${name}, ${subtitle}, ${modelSourceLabel(modelSource(option))}${active ? t("models_ui.current_model_suffix") : ""}`}
                tabIndex={blocked ? -1 : 0} className={`group/model px-2 data-disabled:opacity-55 ${guideEnabled ? "min-h-8 gap-2 rounded-md py-1 text-xs" : "min-h-9 gap-2.5 rounded-lg py-1.5 text-sm"}`}
                onFocus={() => setHighlighted(option)} onClick={() => select(option)}
                onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); select(option); } }}
              />}>
                <ProviderMark model={option} description={option.description} plainFreeModel={plainFreeModel} />
                <span data-slot="model-label" className={`min-w-0 flex-1 ${guideEnabled ? "leading-[18px]" : "leading-5"}`}>
                  <span className={`block truncate${active ? " font-medium" : ""}`} title={name}>{name}</span>
                  {meta ? <span className="block truncate text-xs text-muted-foreground" title={meta}>{meta}</span> : null}
                </span>
                {guideEnabled ? <ModelGuideDetails option={option} snapshot={guide.snapshot} open={guideDetailsKey === key} onHover={() => { if (Date.now() >= guideHoverBlockedUntil.current) setGuideDetailsKey(key); }} onOpenChange={open => setGuideDetailsKey(previous => { if (open) return key; if (previous !== key) return previous; guideHoverBlockedUntil.current = Date.now() + 500; return null; })} /> : freeFirst && option.isFree ? <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">{t("secondary_ui.models.group_free")}</span> : null}
                {applies ? <span data-testid="model-search-applies" className="shrink-0 text-xs text-muted-foreground">{applies}</span> : null}
                {shortcutLabels.get(key) ? <kbd data-testid="model-shortcut-key" className="shrink-0 rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">{shortcutLabels.get(key)}</kbd> : null}
                {/* Fixed trailing slots keep checks aligned; pin shows on pointer or focus (keyboard: ⇧P). */}
                <span className="flex size-6 shrink-0 items-center justify-center">{!fixed && !blocked ? <Button type="button" variant="ghost" size="icon-sm" aria-label={`${pinLabel}: ${name}`} title={pinLabel}
                  className="size-6 text-muted-foreground opacity-0 transition-opacity duration-150 hover:text-foreground focus:opacity-100 group-hover/model:opacity-100 group-focus-within/model:opacity-100"
                  onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }} onKeyDown={(event) => event.stopPropagation()}
                  onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggle(option); }}>
                  {pinned.has(key) ? <PinOff aria-hidden="true" strokeWidth={1.5} className="size-3.5" /> : <Pin aria-hidden="true" strokeWidth={1.5} className="size-3.5" />}
                </Button> : null}</span>
                <span data-slot="model-selection" className="flex size-4 shrink-0 items-center justify-center">{active ? <Check aria-hidden="true" className="size-4 text-foreground" /> : null}</span>
              </ActionContextMenu>;
            }}</CommandCollection>
          </CommandGroup>}
        </CommandList>
        {loading && hasOptions ? <ModelLoadingRows /> : null}
        {failed && !verified && hasOptions && !query.trim() ? <ModelLoadingRows rows={2} label={t("models_ui.other_models_not_loaded")} still /> : null}
      </CommandPanel>
      {guideEnabled && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span role="status">{guideError ? "No pude consultar la actualización" : guide.snapshot?.status.error ? "Última copia válida · actualización pendiente" : guide.snapshot ? `${guideRatedCount} referencias · ${guideEstimatedCount} estimados · ${options.length - guideRatedCount - guideEstimatedCount} sin datos` : guide.isError ? "Catálogo sin conexión" : "Catálogo local"}</span>
        {guide.snapshot?.status.remoteConfigured && <Button type="button" variant="ghost" size="sm" disabled={guideBusy} onClick={() => { setGuideBusy(true); setGuideError(false); void guide.refresh().catch(() => setGuideError(true)).finally(() => setGuideBusy(false)); }}>Actualizar catálogo</Button>}
      </div>}
      {failed ? <PickerNotice tone={verified ? "neutral" : "error"} role="alert" testId="model-catalog-error" action={<Button size="sm" variant="outline" disabled={!catalogState?.onRetry || retryBusy || catalogState.refreshing} onClick={() => void retry()}>{t("common.retry")}</Button>}>
        {verified ? <>{t("models_ui.showing_models_from")} <time dateTime={verified.toISOString()}>{verified.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time>{t("models_ui.couldnt_refresh")}</> : hasOptions ? t("models_ui.rest_not_loaded") : t("models_ui.models_not_loaded")}
      </PickerNotice> : null}
      {retainedCopy && !query.trim() && !(isAutoModel(current) && autoRow && autoRow.state !== "ready") ? <PickerNotice action={<>
        {retained?.reason === "unavailable" && catalogState?.onRetry ? <Button size="sm" variant="outline" disabled={retryBusy || catalogState.refreshing} onClick={() => void retry()}>{t("common.refresh")}</Button> : null}
        {retained?.reason === "disabled" && onOpenProviderSettings ? <Button size="sm" variant="outline" onClick={onOpenProviderSettings}>{t("models_ui.ai_providers")}</Button> : null}
      </>}>{retainedCopy.detail}</PickerNotice> : null}
      {autoRow && autoRow.state !== "ready" ? <AutoPickerRecovery state={autoRow.state} code={autoRow.code} resetsAt={autoRow.resetsAt} onRetry={onRetryAuto} onReload={onReloadWorkspace} hasAlternatives={Boolean(alternativeKey)} />
        : openWorkModelsSyncing ? <AutoPickerRecovery state="sync" onReload={onReloadWorkspace} /> : null}
      {empty ? <PickerNotice action={onConnectProvider ? <Button size="sm" onClick={onConnectProvider}>{t("models.connect_provider")}</Button> : null}>{t("models_ui.nothing_connected")}</PickerNotice> : null}
      {focusAlternative && !alternativeKey && hasOptions && onConnectProvider ? <PickerNotice action={<Button size="sm" variant="outline" onClick={onConnectProvider}>{t("models.connect_provider")}</Button>}>{t("models_ui.nothing_else_connected")}</PickerNotice> : null}
      {footer}
    </Command>
  </div>;
}
