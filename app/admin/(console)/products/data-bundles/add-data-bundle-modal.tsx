"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { button } from "@/components/admin/kit";
import { inferCategoryFromValidity, dataAmountMbFromName } from "@/lib/test-engine/plan-parser";
import { cn } from "@/lib/utils";
import { saveDataBundle, syncProviderCatalogue } from "../../actions";
import AdminIcon from "../../admin-icon";
import AdminSelect from "../../admin-select";
import { AdminModal } from "../../admin-ui";
import {
  dataLabel,
  formatOfferOptionLabel,
  getOfferValidity,
  matchesOfferSearch,
  offerFacets,
  offerPlanType,
  offerSizeMb,
  type Category,
  type Offer,
  type OfferFacets,
  type Provider,
} from "./data-bundle-utils";
import styles from "./add-data-bundle-modal.module.css";

const money = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const networks = [
  { value: "mtn", label: "MTN", color: "#eab308" },
  { value: "airtel", label: "Airtel", color: "#f43f5e" },
  { value: "glo", label: "Glo", color: "#10b981" },
  { value: "9mobile", label: "9mobile", color: "#0ea5e9" },
] as const;

const noFilters: OfferFacets = { size: "", type: "", duration: "" };
const quickMarkups = [20, 50, 100, 200];
const durationOrder = ["Daily", "Weekly", "Monthly", "Long Term", "Night & Weekend"];

export default function AddDataBundleModal({
  providers,
  offers,
  categories,
  onClose,
  onSaved,
}: {
  providers: Provider[];
  offers: Offer[];
  categories: Category[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const [network, setNetwork] = useState("mtn");
  const [providerId, setProviderId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(noFilters);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [retail, setRetail] = useState("");
  const [margin, setMargin] = useState("");
  const [cashback, setCashback] = useState("0");
  const [status, setStatus] = useState("active");
  const [placement, setPlacement] = useState("none");
  const [badge, setBadge] = useState("");
  const [fallbackProviderId, setFallbackProviderId] = useState("");
  const [fallbackOfferId, setFallbackOfferId] = useState("");
  const [dataAmountMb, setDataAmountMb] = useState("");
  const [validity, setValidity] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const [syncing, startSync] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function trapFocus(event: KeyboardEvent) {
      if (event.key !== "Tab" || event.defaultPrevented) return;
      const dialog = formRef.current?.closest('[role="dialog"]');
      const controls = Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), summary, [tabindex="0"]',
        ) ?? [],
      ).filter((element) => element.getClientRects().length && element.tabIndex >= 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, []);

  useEffect(() => {
    formRef.current?.querySelector<HTMLInputElement>("#bundle-plan-search")?.focus();
  }, []);

  const scopedOffers = useMemo(
    () =>
      offers
        .filter(
          (offer) =>
            offer.network_slug === network &&
            (!providerId || offer.provider_id === providerId) &&
            offer.is_available,
        )
        .map((offer) => ({ offer, mb: offerSizeMb(offer), facets: offerFacets(offer) }))
        .sort((a, b) => (a.mb || Infinity) - (b.mb || Infinity) || a.offer.provider_cost - b.offer.provider_cost),
    [offers, network, providerId],
  );

  // Each menu lists only values that exist alongside the other active filters.
  const facetOptions = useMemo(() => {
    const valuesFor = (key: keyof OfferFacets) => {
      const values = new Set<string>();
      for (const { facets } of scopedOffers) {
        const fits = (Object.keys(filters) as Array<keyof OfferFacets>).every(
          (other) => other === key || !filters[other] || facets[other] === filters[other],
        );
        if (fits) values.add(facets[key]);
      }
      if (filters[key]) values.add(filters[key]);
      return [...values];
    };
    const rank = (value: string) => (durationOrder.indexOf(value) + 1 || durationOrder.length + 1);
    const toOptions = (all: string, values: string[]) => [
      { value: "", label: all },
      ...values.map((value) => ({ value, label: value })),
    ];
    return {
      size: toOptions("All Sizes", valuesFor("size")),
      type: toOptions("All Types", valuesFor("type").sort((a, b) => Number(a === "Other") - Number(b === "Other") || a.localeCompare(b))),
      duration: toOptions("All Durations", valuesFor("duration").sort((a, b) => rank(a) - rank(b))),
    };
  }, [scopedOffers, filters]);

  const visibleOffers = useMemo(
    () =>
      scopedOffers
        .filter(
          ({ offer, facets }) =>
            (Object.keys(filters) as Array<keyof OfferFacets>).every(
              (key) => !filters[key] || facets[key] === filters[key],
            ) && matchesOfferSearch(offer, query),
        ),
    [scopedOffers, filters, query],
  );

  const selected = offers.find((offer) => offer.id === selectedId && offer.is_available);
  const selectedValidity = selected ? getOfferValidity(selected).label : "";
  const cost = selected?.provider_cost ?? 0;
  const netProfit = Number(retail || 0) - cost - Number(cashback || 0);
  const activeNetwork = networks.find((item) => item.value === network) ?? networks[0];
  const networkLabel = activeNetwork.label;
  const hasFilters = Boolean(query || providerId || filters.size || filters.type || filters.duration);
  const categoriesForNetwork = categories.filter((item) => item.network_slug === network);
  const fallbackOffers = offers.filter(
    (offer) =>
      offer.network_slug === network && offer.provider_id === fallbackProviderId && offer.is_available,
  );
  const fallbackOffer = fallbackOffers.find(
    (offer) => offer.id === fallbackOfferId && offer.provider_id !== selected?.provider_id,
  );
  const missingSize = selected && !(selected.data_amount_mb ?? dataAmountMbFromName(selected.provider_name));
  const missingValidity = selected && !getOfferValidity(selected).label;

  function chooseOffer(offer: Offer) {
    if (offer.id === selectedId) return;
    const nextValidity = getOfferValidity(offer);
    setSelectedId(offer.id);
    setName(`${networkLabel} ${dataLabel(offer)} ${nextValidity.label || "Data"}`);
    setCategory(inferCategoryFromValidity(nextValidity.label, nextValidity.hours, categoriesForNetwork));
    setDataAmountMb(String(offer.data_amount_mb ?? dataAmountMbFromName(offer.provider_name) ?? ""));
    setValidity(nextValidity.label);
    setRetail(margin ? String(offer.provider_cost + Number(margin)) : "");
    setFallbackProviderId("");
    setFallbackOfferId("");
    setFeedback(null);
  }

  function clearFilters() {
    setQuery("");
    setProviderId("");
    setFilters(noFilters);
  }

  function applyMarkup(value: string) {
    setMargin(value);
    if (value !== "") setRetail(String(cost + Number(value)));
  }

  function changeNetwork(value: string) {
    setNetwork(value);
    setSelectedId("");
    setName("");
    setCategory("");
    setDataAmountMb("");
    setValidity("");
    setRetail("");
    setQuery("");
    setFilters(noFilters);
    setFallbackProviderId("");
    setFallbackOfferId("");
    setFeedback(null);
  }

  function syncProvider() {
    startSync(async () => {
      try {
        const result = await syncProviderCatalogue({ providerId });
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok) router.refresh();
      } catch {
        setFeedback({ tone: "error", text: "Could not sync plans. Try again." });
      }
    });
  }

  function submit() {
    if (!selected || saving) return;
    const invalid = Array.from(formRef.current?.querySelectorAll<HTMLInputElement>("input") ?? []).find(
      (input) => !input.validity.valid,
    );
    if (invalid) {
      const label = invalid.labels?.[0]?.textContent?.trim() || "Value";
      const text = invalid.validity.valueMissing
        ? `Enter ${label.toLowerCase()}.`
        : invalid.validity.rangeUnderflow
          ? `${label} must be at least ${invalid.min}.`
          : invalid.validity.rangeOverflow
            ? `${label} cannot exceed ${invalid.max}.`
            : `Enter a valid ${label.toLowerCase()}.`;
      setFeedback({ tone: "error", text });
      const details = invalid.closest("details");
      if (details) details.open = true;
      invalid.focus();
      return;
    }
    if (!category) {
      setFeedback({ tone: "error", text: "Choose a duration group." });
      document.getElementById("bundle-duration")?.focus();
      return;
    }
    if (fallbackProviderId && !fallbackOffer) {
      setFeedback({ tone: "error", text: "Choose a backup plan or clear the backup provider." });
      formRef.current?.querySelector<HTMLDetailsElement>("details")?.setAttribute("open", "");
      document.getElementById("bundle-backup-plan")?.focus();
      return;
    }
    setFeedback(null);
    startSave(async () => {
      try {
        const result = await saveDataBundle({
          name,
          network,
          category,
          dataAmountMb: Number(dataAmountMb),
          validity,
          providerCatalogueItemId: selected.id,
          providerId: selected.provider_id,
          providerProductCode: selected.provider_product_code,
          providerCost: selected.provider_cost,
          fallbackProviderId: fallbackOffer?.provider_id ?? null,
          fallbackCatalogueItemId: fallbackOffer?.id ?? null,
          fallbackProductCode: fallbackOffer?.provider_product_code ?? null,
          fallbackCost: fallbackOffer?.provider_cost ?? 0,
          sellingPrice: Number(retail),
          cashbackAmount: Number(cashback) || 0,
          placement,
          badge: badge.trim() || null,
          status,
        });
        if (result.ok) onSaved(result.message);
        else setFeedback({ tone: "error", text: result.message });
      } catch {
        setFeedback({ tone: "error", text: "Could not save this bundle. Try again." });
      }
    });
  }

  return (
    <AdminModal
      title="Add Data Bundle"
      onClose={() => {
        if (!saving) onClose();
      }}
      width={1240}
      flush
    >
      <form
        ref={formRef}
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className={styles.layout} style={{ "--network": activeNetwork.color } as CSSProperties}>
          <fieldset
            className={styles.picker}
            disabled={saving}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
            }}
          >
            <legend className="sr-only">Choose a Supplier Plan</legend>
            <div className={styles.filters}>
              <fieldset className={styles.networks}>
                <legend className="sr-only">Network</legend>
                <span
                  aria-hidden="true"
                  className={styles.networkThumb}
                  style={{
                    transform: `translateX(${networks.findIndex((item) => item.value === network) * 100}%)`,
                  }}
                />
                {networks.map((item) => (
                  <label key={item.value} data-active={network === item.value}>
                    <input
                      type="radio"
                      name="bundle-network"
                      value={item.value}
                      checked={network === item.value}
                      onChange={() => changeNetwork(item.value)}
                    />
                    <span className={styles.networkDot} style={{ background: item.color }} />
                    {item.label}
                  </label>
                ))}
              </fieldset>
              <div className={styles.search}>
                <AdminIcon name="search" />
                <input
                  id="bundle-plan-search"
                  aria-label="Search supplier plans"
                  placeholder="Search data size, plan or code"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query ? (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>
                    <AdminIcon name="close" />
                  </button>
                ) : null}
              </div>
              <div className={styles.filterRow}>
                <AdminSelect
                  ariaLabel="Provider"
                  className={cn(providerId && styles.activeFilter)}
                  value={providerId}
                  searchable={providers.length > 7}
                  options={[
                    { value: "", label: "All Providers" },
                    ...providers.map((provider) => ({ value: provider.id, label: provider.name })),
                  ]}
                  onValueChange={(value) => {
                    setProviderId(value);
                    setFeedback(null);
                  }}
                />
                <AdminSelect
                  ariaLabel="Data size"
                  className={cn(filters.size && styles.activeFilter)}
                  value={filters.size}
                  searchable
                  searchPlaceholder="Search sizes"
                  options={facetOptions.size}
                  onValueChange={(size) => setFilters((current) => ({ ...current, size }))}
                />
                <AdminSelect
                  ariaLabel="Plan type"
                  className={cn(filters.type && styles.activeFilter)}
                  value={filters.type}
                  options={facetOptions.type}
                  onValueChange={(type) => setFilters((current) => ({ ...current, type }))}
                />
                <AdminSelect
                  ariaLabel="Duration"
                  className={cn(filters.duration && styles.activeFilter)}
                  value={filters.duration}
                  options={facetOptions.duration}
                  onValueChange={(duration) => setFilters((current) => ({ ...current, duration }))}
                />
                {providerId ? (
                  <button
                    type="button"
                    className={styles.sync}
                    aria-label="Sync provider plans"
                    disabled={syncing}
                    onClick={syncProvider}
                  >
                    <AdminIcon name="refresh" className={cn(syncing && "animate-spin")} />
                  </button>
                ) : null}
              </div>
            </div>
            <div className={styles.listHeader}>
              <span aria-live="polite">
                {visibleOffers.length} {visibleOffers.length === 1 ? "plan" : "plans"}
              </span>
              <button type="button" className={styles.clear} data-visible={hasFilters} disabled={!hasFilters} onClick={clearFilters}>
                Clear filters
              </button>
            </div>
            <fieldset className={styles.offers}>
              <legend className="sr-only">Supplier plan</legend>
              {visibleOffers.length ? (
                visibleOffers.map(({ offer, facets }) => (
                  <label key={offer.id} className={styles.offer} data-selected={selectedId === offer.id}>
                    <input
                      type="radio"
                      name="supplier-plan"
                      value={offer.id}
                      checked={selectedId === offer.id}
                      onChange={() => chooseOffer(offer)}
                    />
                    <strong className={styles.size}>{offerSizeMb(offer) ? dataLabel(offer) : "—"}</strong>
                    <span className={styles.offerInfo} title={offer.provider_name}>
                      <span className={styles.tags}>
                        <span className={styles.typeTag} data-type={facets.type}>{offerPlanType(offer)}</span>
                        {getOfferValidity(offer).label ? (
                          <span className={styles.durationTag} data-duration={facets.duration}>
                            {getOfferValidity(offer).label}
                          </span>
                        ) : null}
                      </span>
                      <span className={styles.source}>
                        {providers.find((provider) => provider.id === offer.provider_id)?.name ?? "Supplier"} ·{" "}
                        {offer.provider_product_code}
                      </span>
                    </span>
                    <strong className={styles.cost}>{money.format(offer.provider_cost)}</strong>
                    <span className={styles.radio} aria-hidden="true">
                      {selectedId === offer.id ? <AdminIcon name="check" /> : null}
                    </span>
                  </label>
                ))
              ) : (
                <div className={styles.empty}>
                  <AdminIcon name="wifi" />
                  <strong>No Matching Plans</strong>
                  <button
                    type="button"
                    onClick={clearFilters}
                  >
                    Reset Filters
                  </button>
                </div>
              )}
            </fieldset>
          </fieldset>
          <div className={styles.editor}>
            <div
              className={styles.selectedPlan}
              data-empty={!selected || undefined}
              aria-live="polite"
            >
              {selected ? (
                <>
                  <div className={styles.planTop}>
                    <strong className={styles.planSize}>{offerSizeMb(selected) ? dataLabel(selected) : networkLabel}</strong>
                    {selectedValidity ? (
                      <span className={cn(styles.planValidity, styles.durationTag)} data-duration={offerFacets(selected).duration}>
                        {selectedValidity}
                      </span>
                    ) : null}
                  </div>
                  <div className={styles.planMeta} title={selected.provider_name}>
                    <span className={styles.typeTag} data-type={offerFacets(selected).type}>{offerPlanType(selected)}</span>
                    <span>
                      {providers.find((provider) => provider.id === selected.provider_id)?.name} ·{" "}
                      {selected.provider_product_code}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <AdminIcon name="wifi" />
                  <strong>Choose a Plan</strong>
                </>
              )}
            </div>
            <fieldset className={styles.fields} disabled={!selected || saving}>
              <legend className="sr-only">Bundle Details</legend>
              <div className={styles.nameRow}>
                <label className={styles.field} htmlFor="bundle-name">
                  Bundle Name
                  <input
                    id="bundle-name"
                    name="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={160}
                    placeholder="MTN 5GB Monthly"
                  />
                </label>
                <div className={styles.field}>
                  <label htmlFor="bundle-duration">Duration Group</label>
                  <AdminSelect
                    id="bundle-duration"
                    name="category"
                    ariaLabel="Duration Group"
                    value={category}
                    placeholder="Select Group"
                    options={categoriesForNetwork.map((item) => ({ value: item.slug, label: item.name }))}
                    onValueChange={(value) => {
                      setCategory(value);
                      setFeedback(null);
                    }}
                  />
                </div>
              </div>
              {missingSize || missingValidity ? (
                <div className={styles.twoColumns}>
                  {missingSize ? (
                    <label className={styles.field}>
                      Data Size (MB)
                      <input
                        type="number"
                        min="1"
                        max="1000000"
                        required
                        value={dataAmountMb}
                        onChange={(event) => setDataAmountMb(event.target.value)}
                      />
                    </label>
                  ) : null}
                  {missingValidity ? (
                    <label className={styles.field}>
                      Validity
                      <input
                        required
                        minLength={2}
                        maxLength={100}
                        value={validity}
                        onChange={(event) => setValidity(event.target.value)}
                        placeholder="30 Days"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
              <div className={styles.pricing}>
                <label className={styles.field} htmlFor="bundle-selling-price">
                  Selling Price
                </label>
                <div className={styles.priceInput}>
                  <span>₦</span>
                  <input
                    id="bundle-selling-price"
                    name="sellingPrice"
                    type="number"
                    min={cost}
                    step="0.01"
                    placeholder="0.00"
                    required
                    value={retail}
                    onChange={(event) => {
                      setRetail(event.target.value);
                      setMargin(
                        event.target.value && Number(event.target.value) >= cost
                          ? String(Number(event.target.value) - cost)
                          : "",
                      );
                    }}
                  />
                </div>
                <div className={styles.markups} role="group" aria-label="Quick markup">
                  {quickMarkups.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={Boolean(selected) && Number(margin) === value}
                      onClick={() => applyMarkup(String(value))}
                    >
                      +₦{value}
                    </button>
                  ))}
                </div>
                <div className={styles.split} aria-hidden="true">
                  {selected && Number(retail) > 0 && netProfit >= 0 ? (
                    <>
                      <span style={{ flexGrow: cost }} />
                      <span data-part="cashback" style={{ flexGrow: Number(cashback || 0) }} />
                      <span data-part="profit" style={{ flexGrow: netProfit }} />
                    </>
                  ) : null}
                </div>
                <dl className={styles.economics} aria-live="polite">
                  <div>
                    <dt>Supplier Cost</dt>
                    <dd>{selected ? money.format(cost) : "—"}</dd>
                  </div>
                  <div data-loss={retail !== "" && netProfit < 0}>
                    <dt>Net Profit</dt>
                    <dd>{selected && retail ? money.format(netProfit) : "—"}</dd>
                  </div>
                </dl>
              </div>
              <details className={styles.advanced}>
                <summary>
                  <AdminIcon name="sliders" />
                  <span>More Options</span>
                  <AdminIcon name="chevronDown" />
                </summary>
                <div className={styles.advancedFields}>
                  <div className={styles.twoColumns}>
                    <label className={styles.field}>
                      Markup (₦)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={margin}
                        onChange={(event) => applyMarkup(event.target.value)}
                        placeholder="0"
                      />
                    </label>
                    <label className={styles.field}>
                      Cashback (₦)
                      <input
                        type="number"
                        min="0"
                        max={retail !== "" ? Number(retail) : undefined}
                        step="0.01"
                        value={cashback}
                        onChange={(event) => setCashback(event.target.value)}
                      />
                    </label>
                  </div>
                  <div className={styles.twoColumns}>
                    <div className={styles.field}>
                      <label htmlFor="bundle-status">Visibility</label>
                      <AdminSelect
                        id="bundle-status"
                        value={status}
                        options={[
                          { value: "active", label: "Live" },
                          { value: "draft", label: "Draft" },
                          { value: "disabled", label: "Off" },
                        ]}
                        onValueChange={setStatus}
                      />
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="bundle-placement">Placement</label>
                      <AdminSelect
                        id="bundle-placement"
                        value={placement}
                        options={[
                          { value: "none", label: "Standard List" },
                          { value: "home_quick", label: "Home Quick Row" },
                          { value: "data_top", label: "Top Picks" },
                          { value: "data_recommended", label: "Recommended" },
                        ]}
                        onValueChange={setPlacement}
                      />
                    </div>
                  </div>
                  <label className={styles.field}>
                    Badge
                    <input
                      maxLength={24}
                      value={badge}
                      onChange={(event) => setBadge(event.target.value)}
                      placeholder="Best Value"
                    />
                  </label>
                  <div className={styles.backup}>
                    <h3>Backup Route</h3>
                    <div className={styles.twoColumns}>
                      <div className={styles.field}>
                        <label htmlFor="bundle-backup-provider">Provider</label>
                        <AdminSelect
                          id="bundle-backup-provider"
                          value={fallbackProviderId}
                          options={[
                            { value: "", label: "None" },
                            ...providers
                              .filter((provider) => provider.id !== selected?.provider_id)
                              .map((provider) => ({ value: provider.id, label: provider.name })),
                          ]}
                          onValueChange={(value) => {
                            setFallbackProviderId(value);
                            setFallbackOfferId("");
                          }}
                        />
                      </div>
                      <div className={styles.field}>
                        <label htmlFor="bundle-backup-plan">Plan</label>
                        <AdminSelect
                          id="bundle-backup-plan"
                          value={fallbackOfferId}
                          disabled={!fallbackProviderId}
                          searchable
                          placeholder="Choose Plan"
                          options={[
                            { value: "", label: "None" },
                            ...fallbackOffers.map((offer) => ({
                              value: offer.id,
                              label: formatOfferOptionLabel(offer),
                              description: money.format(offer.provider_cost),
                            })),
                          ]}
                          onValueChange={setFallbackOfferId}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </details>
            </fieldset>
          </div>
        </div>

        {feedback ? (
          <div
            className={styles.feedback}
            data-tone={feedback.tone}
            role={feedback.tone === "error" ? "alert" : "status"}
          >
            <AdminIcon name={feedback.tone === "error" ? "alert" : "check"} />
            {feedback.text}
          </div>
        ) : null}
        <footer className={styles.footer}>
          <button type="button" className={button.secondary} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={button.primary} disabled={saving || !selected}>
            {saving
              ? "Saving…"
              : status === "active"
                ? "Publish Bundle"
                : status === "draft"
                  ? "Save Draft"
                  : "Save Bundle"}
          </button>
        </footer>
      </form>
    </AdminModal>
  );
}
