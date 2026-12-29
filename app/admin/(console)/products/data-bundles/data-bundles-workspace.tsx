"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  button,
  card,
  PageHeader,
  SectionTitle,
  StatBand,
  StatusBadge,
} from "@/components/admin/kit";
import {
  FilterPicker,
  PurchaseStatusFilter,
  Segmented,
  statusOptionsFrom,
} from "@/components/admin/list-controls";
import type { PurchaseFilter } from "@/lib/admin/purchases";
import { cn } from "@/lib/utils";
import {
  checkSingleDataBundleHealth,
  deleteDataBundle,
  runDataBundleHealthCheck,
  runProviderRequeryNow,
  saveDataBundle,
  syncAllDataProviders,
  toggleDataBundleStatus,
} from "../../actions";
import type { HealthOverrideMode, PlanHealthSnapshot } from "../../../../../lib/services/plan-health";
import AdminIcon from "../../admin-icon";
import AdminSelect from "../../admin-select";
import { AdminConfirm, AdminModal } from "../../admin-ui";
import ExportAction from "../../export-action";
import styles from "../../../admin.module.css";
import AddDataBundleModal from "./add-data-bundle-modal";
import {
  dataLabel,
  formatOfferOptionLabel,
  getOfferValidity,
  parseSearchTokens,
  type Category,
  type Offer,
  type Provider,
} from "./data-bundle-utils";
import { dataAmountMbFromName } from "../../../../../lib/test-engine/plan-parser";

type ProductProviderOffer = {
  product_id: string;
  provider_id: string;
  provider_catalogue_item_id: string | null;
  provider_product_code: string;
  provider_cost: number;
  priority: number;
  status: string;
  provider: { id?: string; name: string; slug?: string } | { id?: string; name: string; slug?: string }[] | null;
};
type Bundle = {
  id: string;
  name: string;
  network: string | null;
  description: string | null;
  provider_cost: number;
  selling_price: number;
  cashback_amount?: number | null;
  status: string;
  metadata?: { data_amount_mb?: number; category?: string; health?: Partial<PlanHealthSnapshot> } | null;
  provider_id?: string | null;
  provider_product_code?: string | null;
  validity?: string | null;
  provider: { id?: string; name: string } | { id?: string; name: string }[] | null;
  placement: { surface: string; badge: string | null; is_active: boolean }[] | null;
};
type DataCoupon = {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  max_discount?: number | null;
  service_type: string;
  used_count?: number;
  max_uses?: number | null;
};
type DataAnalyticsSummary = {
  revenue30d: number;
  supplierCost30d: number;
  grossProfit30d: number;
  cashbackCost30d: number;
  discountCost30d: number;
  totalOrders30d: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
  successRate: number;
  byNetwork: Array<{ network: string; total: number; success: number; revenue: number; profit: number }>;
  byProvider: Array<{ providerId: string; name: string; total: number; success: number; revenue: number; profit: number }>;
};

const EMPTY_ANALYTICS: DataAnalyticsSummary = {
  revenue30d: 0,
  supplierCost30d: 0,
  grossProfit30d: 0,
  cashbackCost30d: 0,
  discountCost30d: 0,
  totalOrders30d: 0,
  successfulCount: 0,
  failedCount: 0,
  pendingCount: 0,
  successRate: 0,
  byNetwork: [],
  byProvider: [],
};

const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });

function pickOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export default function DataBundlesWorkspace({
  providers,
  offers,
  bundles,
  categories,
  productOffers = [],
  recentPurchases = [],
  purchaseFilter,
  cashbackEnabled = true,
  activeCoupons = [],
  analytics = EMPTY_ANALYTICS,
}: {
  providers: Provider[];
  offers: Offer[];
  bundles: Bundle[];
  categories: Category[];
  productOffers?: ProductProviderOffer[];
  recentPurchases?: Record<string, unknown>[];
  purchaseFilter?: PurchaseFilter;
  cashbackEnabled?: boolean;
  activeCoupons?: DataCoupon[];
  analytics?: DataAnalyticsSummary;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"inventory" | "purchases" | "analytics">(
    purchaseFilter?.status ? "purchases" : "inventory",
  );

  // Add Studio state
  const [studioOpen, setStudioOpen] = useState(false);

  // Directory filters
  const [tableNetwork, setTableNetwork] = useState("all");
  const [tableCategory, setTableCategory] = useState("all");
  const [tableQuery, setTableQuery] = useState("");
  const [tableStatus, setTableStatus] = useState("");
  const statusOptions = useMemo(() => statusOptionsFrom(bundles, (bundle) => bundle.status), [bundles]);

  // Edit Drawer state
  const [editingBundle, setEditingBundle] = useState<Bundle | null>(null);
  const [editRetail, setEditRetail] = useState("");
  const [editMargin, setEditMargin] = useState("");
  const [editCashback, setEditCashback] = useState("0");
  const [editStatus, setEditStatus] = useState<"active" | "draft" | "disabled">("draft");
  const [editProviderId, setEditProviderId] = useState("");
  const [editOfferId, setEditOfferId] = useState("");
  const [editFallbackProviderId, setEditFallbackProviderId] = useState("");
  const [editFallbackOfferId, setEditFallbackOfferId] = useState("");
  const [editHealthOverride, setEditHealthOverride] = useState<HealthOverrideMode>("auto");
  const [editAdvisoryNote, setEditAdvisoryNote] = useState("");

  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [deletingBundle, setDeletingBundle] = useState<Bundle | null>(null);
  const [saving, startSave] = useTransition();
  const [syncing, startSync] = useTransition();
  const [checkingHealth, startHealthCheck] = useTransition();
  const [opPending, startOp] = useTransition();

  const offersByProduct = useMemo(() => {
    const map = new Map<string, ProductProviderOffer[]>();
    for (const po of productOffers) {
      if (po.status !== "active") continue;
      const list = map.get(po.product_id) ?? [];
      list.push(po);
      map.set(po.product_id, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.priority - b.priority);
    }
    return map;
  }, [productOffers]);

  const publishedNetworks = [
    { id: "all", label: "All Networks" },
    { id: "mtn", label: "MTN" },
    { id: "airtel", label: "Airtel" },
    { id: "glo", label: "GLO" },
    { id: "9mobile", label: "9mobile" },
  ];

  const availableTableCategories = useMemo(() => {
    if (tableNetwork === "all") {
      const seen = new Set<string>();
      const list: { slug: string; name: string }[] = [];
      categories.forEach((cat) => {
        if (!seen.has(cat.slug.toLowerCase())) {
          seen.add(cat.slug.toLowerCase());
          list.push({ slug: cat.slug, name: cat.name });
        }
      });
      return list;
    }
    return categories.filter((c) => c.network_slug.toLowerCase() === tableNetwork.toLowerCase());
  }, [categories, tableNetwork]);

  function getBundleCategory(bundle: Bundle) {
    if (bundle.metadata?.category) {
      const found = categories.find((c) => c.slug.toLowerCase() === bundle.metadata?.category?.toLowerCase());
      return found ? found.name : bundle.metadata.category;
    }
    if (bundle.description) {
      const parts = bundle.description.split("·").map((s) => s.trim());
      if (parts.length >= 2) {
        const found = categories.find((c) => c.slug.toLowerCase() === parts[1].toLowerCase());
        return found ? found.name : parts[1];
      }
    }
    return "General";
  }

  function getNetworkBundleCount(net: string) {
    if (net === "all") return bundles.length;
    return bundles.filter((b) => b.network?.toLowerCase() === net.toLowerCase()).length;
  }

  function getCategoryBundleCount(catSlug: string) {
    return bundles.filter((b) => {
      if (tableNetwork !== "all" && b.network?.toLowerCase() !== tableNetwork.toLowerCase()) return false;
      if (catSlug === "all") return true;
      const cat = b.metadata?.category?.toLowerCase();
      const desc = b.description?.toLowerCase() ?? "";
      return cat === catSlug.toLowerCase() || desc.includes(catSlug.toLowerCase());
    }).length;
  }

  const visibleBundles = useMemo(() => {
    return bundles.filter((bundle) => {
      if (tableStatus && bundle.status !== tableStatus) return false;
      if (tableNetwork !== "all" && bundle.network?.toLowerCase() !== tableNetwork.toLowerCase()) return false;
      if (tableCategory !== "all") {
        const cat = bundle.metadata?.category?.toLowerCase();
        const desc = (bundle.description ?? "").toLowerCase();
        if (cat !== tableCategory.toLowerCase() && !desc.includes(tableCategory.toLowerCase())) return false;
      }
      if (tableQuery.trim()) {
        const terms = parseSearchTokens(tableQuery);
        const searchIndex = `${bundle.name} ${bundle.description ?? ""} ${bundle.network ?? ""} ${bundle.validity ?? ""} ${bundle.provider_product_code ?? ""}`.toLowerCase();
        if (!terms.every((term) => searchIndex.includes(term))) return false;
      }
      return true;
    });
  }, [bundles, tableNetwork, tableCategory, tableQuery, tableStatus]);

  function syncAll() {
    startSync(async () => {
      const result = await syncAllDataProviders();
      setNotice({ tone: result.ok ? "success" : "error", text: result.message });
      if (result.ok) router.refresh();
    });
  }

  function quickToggleStatus(bundle: Bundle) {
    const nextStatus = bundle.status === "active" ? "disabled" : "active";
    setBusyBundleId(bundle.id);
    startOp(async () => {
      try {
        const result = await toggleDataBundleStatus({ id: bundle.id, status: nextStatus });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok) router.refresh();
      } finally {
        setBusyBundleId(null);
      }
    });
  }

  function confirmDelete(bundle: Bundle) {
    setBusyBundleId(bundle.id);
    startOp(async () => {
      try {
        const result = await deleteDataBundle({ id: bundle.id });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok) router.refresh();
      } finally {
        setBusyBundleId(null);
        setDeletingBundle(null);
      }
    });
  }

  function quickRequeryTx(transactionId: string) {
    setBusyTxId(transactionId);
    startOp(async () => {
      try {
        const result = await runProviderRequeryNow({
          transactionId,
          reason: "Requeried directly from Data Bundles workspace.",
        });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        router.refresh();
      } finally {
        setBusyTxId(null);
      }
    });
  }

  const availableEditOffers = useMemo(() => {
    if (!editingBundle) return [];
    const net = (editingBundle.network || "mtn").toLowerCase();
    return offers.filter((o) => {
      if ((o.network_slug || "").toLowerCase() !== net) return false;
      if (editProviderId && o.provider_id !== editProviderId) return false;
      return o.is_available;
    });
  }, [offers, editingBundle, editProviderId]);

  const availableEditFallbackOffers = useMemo(() => {
    if (!editingBundle || !editFallbackProviderId) return [];
    const net = (editingBundle.network || "mtn").toLowerCase();
    return offers.filter(
      (o) => (o.network_slug || "").toLowerCase() === net && o.provider_id === editFallbackProviderId && o.is_available,
    );
  }, [offers, editingBundle, editFallbackProviderId]);

  const activeEditOffer = useMemo(() => offers.find((o) => o.id === editOfferId), [offers, editOfferId]);
  const activeEditFallbackOffer = useMemo(() => offers.find((o) => o.id === editFallbackOfferId), [offers, editFallbackOfferId]);
  const editCost = activeEditOffer ? activeEditOffer.provider_cost : (editingBundle?.provider_cost || 0);

  function bundleHealthDisplay(bundle: Bundle) {
    const h = bundle.metadata?.health;
    const effective = h?.overrideStatus && h.overrideStatus !== "auto" ? h.overrideStatus : (h?.status ?? "unverified");
    const rate = typeof h?.successRate === "number" ? `${h.successRate}%` : null;
    const total = typeof h?.recentTotal === "number" && h.recentTotal > 0 ? `${h.recentTotal} tx` : null;
    const statsSub = [rate, total].filter(Boolean).join(" · ");

    if (effective === "outage") {
      return {
        label: h?.catalogueAvailable === false ? "Missing in Sync" : "Unavailable",
        badgeClass: "bg-rose-50 text-rose-700",
        dotClass: "bg-rose-500",
        sub: h?.lastError || statsSub || "Suspended from customer checkout",
      };
    }
    if (effective === "degraded") {
      return {
        label: "Degraded",
        badgeClass: "bg-amber-50 text-amber-700",
        dotClass: "bg-amber-500",
        sub: h?.lastError || statsSub || "Elevated failure rate",
      };
    }
    if (effective === "advisory") {
      return {
        label: "SIM Advisory",
        badgeClass: "bg-sky-50 text-sky-700",
        dotClass: "bg-sky-500",
        sub: h?.customNotice || h?.lastError || "Eligible subscriber SIMs only",
      };
    }
    if (effective === "healthy") {
      return {
        label: "Verified",
        badgeClass: "bg-emerald-50 text-emerald-700",
        dotClass: "bg-emerald-500",
        sub: statsSub || "Live catalogue verified",
      };
    }
    return {
      label: "Unchecked",
      badgeClass: "bg-zinc-100 text-zinc-600",
      dotClass: "bg-zinc-400",
      sub: "Run health check",
    };
  }

  function runHealthCheck() {
    startHealthCheck(async () => {
      const result = await runDataBundleHealthCheck();
      setNotice({ tone: result.ok ? "success" : "error", text: result.message });
      router.refresh();
    });
  }

  function runSingleHealthCheck(productId: string) {
    setBusyBundleId(productId);
    startOp(async () => {
      try {
        const result = await checkSingleDataBundleHealth({ productId });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        router.refresh();
      } finally {
        setBusyBundleId(null);
      }
    });
  }

  function openEditDrawer(bundle: Bundle) {
    setEditingBundle(bundle);
    setEditRetail(String(bundle.selling_price));
    setEditCashback(String(Number(bundle.cashback_amount ?? 0)));
    setEditStatus(
      bundle.status === "active" || bundle.status === "disabled" ? bundle.status : "draft",
    );
    const health = bundle.metadata?.health;
    setEditHealthOverride(health?.overrideStatus ?? "auto");
    setEditAdvisoryNote(health?.customNotice ?? "");
    const costVal = bundle.provider_cost || 0;
    setEditMargin(bundle.selling_price >= costVal ? String(bundle.selling_price - costVal) : "");

    const provider = pickOne(bundle.provider);
    const initialProviderId = bundle.provider_id || provider?.id || "";
    setEditProviderId(initialProviderId);

    const matchedOffer = offers.find(
      (o) =>
        (o.network_slug || "").toLowerCase() === (bundle.network || "").toLowerCase() &&
        (!initialProviderId || o.provider_id === initialProviderId) &&
        (bundle.provider_product_code ? o.provider_product_code === bundle.provider_product_code : false),
    );
    setEditOfferId(matchedOffer?.id || "");

    const activeRoutes = offersByProduct.get(bundle.id) ?? [];
    const fallbackRoute = activeRoutes.find((r) => r.priority > 100 && r.provider_id !== initialProviderId) ?? activeRoutes[1];
    if (fallbackRoute) {
      setEditFallbackProviderId(fallbackRoute.provider_id);
      const matchedFallback = offers.find(
        (o) =>
          o.id === fallbackRoute.provider_catalogue_item_id ||
          (o.provider_id === fallbackRoute.provider_id && o.provider_product_code === fallbackRoute.provider_product_code),
      );
      setEditFallbackOfferId(matchedFallback?.id || "");
    } else {
      setEditFallbackProviderId("");
      setEditFallbackOfferId("");
    }
  }

  function handleEditProviderChange(newProviderId: string) {
    setEditProviderId(newProviderId);
    const net = (editingBundle?.network || "mtn").toLowerCase();
    const providerOffers = offers.filter(
      (o) => (o.network_slug || "").toLowerCase() === net && o.provider_id === newProviderId && o.is_available,
    );
    if (providerOffers.length > 0) {
      const first = providerOffers[0];
      setEditOfferId(first.id);
      const m = Number(editMargin) >= 0 && editMargin !== "" ? Number(editMargin) : 0;
      setEditRetail(String(first.provider_cost + m));
    } else {
      setEditOfferId("");
    }
  }

  function handleEditOfferChange(newOfferId: string) {
    setEditOfferId(newOfferId);
    const offer = offers.find((o) => o.id === newOfferId);
    if (offer) {
      const m = Number(editMargin) >= 0 && editMargin !== "" ? Number(editMargin) : 0;
      setEditRetail(String(offer.provider_cost + m));
    }
  }

  function submitEdit(form: HTMLFormElement) {
    if (!editingBundle) return;
    const fd = new FormData(form);
    const category = String(fd.get("category") || "").trim();
    if (!category) {
      setNotice({ tone: "error", text: "Please select a duration group." });
      return;
    }
    startSave(async () => {
      const selectedOffer = offers.find((o) => o.id === editOfferId);
      const offerVal = selectedOffer ? getOfferValidity(selectedOffer) : null;
      const finalCost = selectedOffer ? selectedOffer.provider_cost : (editingBundle.provider_cost || 0);
      const finalDataAmountMb = selectedOffer
        ? (selectedOffer.data_amount_mb || dataAmountMbFromName(selectedOffer.provider_name) || 0)
        : (Number(editingBundle.metadata?.data_amount_mb) || 0);
      const finalValidity = offerVal?.label || selectedOffer?.validity_label || (editingBundle.validity || "Standard");
      const finalProductCode = selectedOffer ? selectedOffer.provider_product_code : (editingBundle.provider_product_code || null);
      const finalProviderId = editProviderId || (selectedOffer?.provider_id ?? null) || editingBundle.provider_id || null;

      const result = await saveDataBundle({
        id: editingBundle.id,
        name: String(fd.get("name")),
        network: editingBundle.network || "mtn",
        category,
        dataAmountMb: finalDataAmountMb,
        validity: finalValidity,
        providerCatalogueItemId: selectedOffer?.id ?? null,
        providerId: finalProviderId,
        providerProductCode: finalProductCode,
        providerCost: finalCost,
        fallbackProviderId: activeEditFallbackOffer?.provider_id ?? null,
        fallbackCatalogueItemId: activeEditFallbackOffer?.id ?? null,
        fallbackProductCode: activeEditFallbackOffer?.provider_product_code ?? null,
        fallbackCost: activeEditFallbackOffer?.provider_cost ?? 0,
        sellingPrice: Number(editRetail),
        cashbackAmount: Number(editCashback) || 0,
        placement: String(fd.get("placement")),
        badge: String(fd.get("badge")) || null,
        advisoryNote: editAdvisoryNote.trim() || null,
        healthOverride: editHealthOverride,
        status: String(fd.get("status")),
      });
      setNotice({ tone: result.ok ? "success" : "error", text: result.message });
      if (result.ok) {
        setEditingBundle(null);
        router.refresh();
      }
    });
  }

  const activeBundleCount = bundles.filter((b) => b.status === "active").length;
  const editNetProfit = Number(editRetail || 0) - editCost - Number(editCashback || 0);

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Data Bundles"
        actions={
          <>
            <button
              type="button"
              className={button.secondary}
              disabled={checkingHealth}
              onClick={runHealthCheck}
            >
              <AdminIcon name="health" className={cn(checkingHealth && "animate-pulse")} />
              {checkingHealth ? "Checking…" : "Check health"}
            </button>
            <button
              type="button"
              className={button.secondary}
              disabled={syncing}
              onClick={syncAll}
            >
              <AdminIcon name="refresh" className={cn(syncing && "animate-spin")} />
              {syncing ? "Syncing…" : "Sync providers"}
            </button>
            <ExportAction source="service_products" />
            <button type="button" className={button.primary} onClick={() => setStudioOpen(true)}>
              <AdminIcon name="plus" />
              Add bundle
            </button>
          </>
        }
      />

      <StatBand
        stats={[
          { label: "30d success rate", value: `${analytics.successRate}%`, ring: analytics.successRate },
          { label: "30d sales volume", value: money.format(analytics.revenue30d), icon: "wallet", tone: "primary" },
          {
            label: "30d net profit",
            value: money.format(analytics.grossProfit30d),
            icon: analytics.grossProfit30d < 0 ? "trendDown" : "trendUp",
            tone: analytics.grossProfit30d < 0 ? "rose" : "emerald",
          },
          analytics.pendingCount > 0
            ? { label: "Needs attention", value: analytics.pendingCount, icon: "clock", tone: "amber" }
            : { label: "Active bundles", value: `${activeBundleCount}/${bundles.length}`, icon: "wifi", tone: "primary" },
        ]}
      />

      {/* Rewards & Promotions Context Strip */}
      <section className={cn(card, "flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5")}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/admin/platform/features" className="inline-flex items-center gap-2 text-[13px] font-semibold text-zinc-800 hover:text-primary">
            <span className={cn("size-2 rounded-full", cashbackEnabled ? "bg-emerald-500" : "bg-zinc-400")} />
            <span>Cashback {cashbackEnabled ? "Active" : "Paused"}</span>
            <span className="font-mono text-[12px] font-normal text-zinc-500">
              {money.format(analytics.cashbackCost30d)} (30d)
            </span>
          </Link>

          <span className="hidden h-4 w-px bg-[color:var(--a-border)] sm:inline-block" />

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-zinc-800">
              <AdminIcon name="coupon" className="size-4 text-primary" />
              Promos
            </span>
            {activeCoupons.slice(0, 3).map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center rounded-[7px] bg-a-primary-soft px-2 py-0.5 font-mono text-[11.5px] font-semibold text-primary"
              >
                {c.code}
              </span>
            ))}
            <span className="font-mono text-[12px] text-zinc-500">
              {money.format(analytics.discountCost30d)} redeemed
            </span>
          </div>
        </div>

        <Link href="/admin/growth/coupons" className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
          Manage promos
          <AdminIcon name="arrowUpRight" className="size-3.5" />
        </Link>
      </section>

      {notice ? (
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-[8px] border px-4 py-3 text-[13px] font-medium",
            notice.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800",
          )}
        >
          <span className="flex items-center gap-2">
            <AdminIcon name={notice.tone === "success" ? "checkCircle" : "alert"} className="size-4 shrink-0" />
            {notice.text}
          </span>
          <button
            type="button"
            className="rounded-[6px] p-1 text-current opacity-60 hover:opacity-100"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
          >
            <AdminIcon name="close" className="size-3.5" />
          </button>
        </div>
      ) : null}

      {/* Main Workspace Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Data bundle sections"
          value={activeTab}
          onChange={(value) => setActiveTab(value as "inventory" | "purchases" | "analytics")}
          options={[
            { value: "inventory", label: "Bundles", count: bundles.length },
            { value: "purchases", label: "Purchases", count: recentPurchases.length },
            { value: "analytics", label: "Analytics", count: analytics.totalOrders30d },
          ]}
        />
      </div>

      {/* TAB 1: BUNDLE INVENTORY */}
      {activeTab === "inventory" ? (
        <section className={styles.workspacePanel}>
          <div className={styles.directoryHeader}>
            <div className={styles.directoryTop}>
              <div className={styles.directoryTitle}>
                <h2>Bundle directory</h2>
                <span className={styles.countPill}>{visibleBundles.length}</span>
              </div>
              <div className={styles.directoryTools}>
                <label className={styles.directorySearch}>
                  <AdminIcon name="search" />
                  <input
                    value={tableQuery}
                    onChange={(e) => setTableQuery(e.target.value)}
                    placeholder="Search bundles or codes..."
                  />
                </label>
                <FilterPicker
                  value={tableStatus}
                  onChange={setTableStatus}
                  options={statusOptions}
                  allLabel="All statuses"
                  width={150}
                />
                <button
                  type="button"
                  className={button.soft}
                  disabled={checkingHealth}
                  onClick={runHealthCheck}
                >
                  <AdminIcon name="health" className={cn(checkingHealth && "animate-pulse")} />
                  {checkingHealth ? "Checking…" : "Run health check"}
                </button>
              </div>
            </div>

            <nav className={styles.segmentedTabs} aria-label="Network">
              {publishedNetworks.map((net) => {
                const count = getNetworkBundleCount(net.id);
                return (
                  <button
                    key={net.id}
                    type="button"
                    data-active={tableNetwork === net.id}
                    className={styles.networkUnderlineTab}
                    onClick={() => {
                      setTableNetwork(net.id);
                      setTableCategory("all");
                    }}
                  >
                    {net.label}
                    <span className={styles.countPill}>{count}</span>
                  </button>
                );
              })}
            </nav>

            <div className={styles.filterPillRow}>
              <button
                type="button"
                data-active={tableCategory === "all"}
                className={styles.categoryFilterPill}
                onClick={() => setTableCategory("all")}
              >
                All
              </button>
              {availableTableCategories.map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  data-active={tableCategory === cat.slug}
                  className={styles.categoryFilterPill}
                  onClick={() => setTableCategory(cat.slug)}
                >
                  {cat.name}
                  <span className={styles.countPill}>{getCategoryBundleCount(cat.slug)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Desktop Table */}
          <div className={cn(styles.workspaceTableWrap, "hidden md:block")}>
            <table className={styles.workspaceTable}>
              <thead>
                <tr>
                  <th>Bundle</th>
                  <th>Routing & Fallback</th>
                  <th data-align="right">Pricing & Cashback</th>
                  <th>Health</th>
                  <th>Status</th>
                  <th data-align="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleBundles.length ? (
                  visibleBundles.map((bundle) => {
                    const provider = pickOne(bundle.provider);
                    const placement = bundle.placement?.[0];
                    const categoryName = getBundleCategory(bundle);
                    const cashbackAmt = Number(bundle.cashback_amount ?? 0);
                    const netProfit = bundle.selling_price - (bundle.provider_cost || 0) - cashbackAmt;
                    const routes = offersByProduct.get(bundle.id) ?? [];
                    const fallbackRoute = routes.find((r) => r.priority > 100) ?? routes[1];
                    const fallbackProvider = fallbackRoute ? pickOne(fallbackRoute.provider) : null;
                    const health = bundleHealthDisplay(bundle);

                    return (
                      <tr key={bundle.id}>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong>{bundle.name}</strong>
                            <small className="font-mono">
                              {bundle.network?.toUpperCase() || "DATA"} · {categoryName}
                              {bundle.provider_product_code ? ` · ${bundle.provider_product_code}` : ""}
                              {placement?.is_active ? ` · ${placement.badge || placement.surface.replace("_", " ")}` : ""}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong>{provider ? provider.name : "Unlinked"}</strong>
                            <small className="font-mono">
                              {provider ? `Cost ${money.format(bundle.provider_cost)}` : "No offer"}
                              {fallbackProvider ? ` · Fallback: ${fallbackProvider.name}` : ""}
                            </small>
                          </div>
                        </td>
                        <td data-align="right">
                          <div className={styles.cellValue}>
                            <strong>{money.format(bundle.selling_price)}</strong>
                            <small className="font-mono">
                              {cashbackAmt > 0 ? `+${money.format(cashbackAmt)} CB · ` : ""}
                              {netProfit >= 0 ? `+${money.format(netProfit)}` : money.format(netProfit)} net
                            </small>
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => runSingleHealthCheck(bundle.id)}
                            disabled={opPending && busyBundleId === bundle.id}
                            className="group flex cursor-pointer flex-col items-start gap-0.5 rounded-[8px] px-1.5 py-1 -mx-1.5 text-left transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                            title="Click to run health check"
                          >
                            <span
                              className={cn(
                                "inline-flex w-fit items-center gap-1.5 rounded-[7px] border border-transparent px-2 py-0.5 text-[11.5px] font-semibold transition-colors group-hover:border-primary/20",
                                health.badgeClass,
                              )}
                            >
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  health.dotClass,
                                  opPending && busyBundleId === bundle.id && "animate-ping",
                                )}
                              />
                              {opPending && busyBundleId === bundle.id ? "Checking…" : health.label}
                            </span>
                            <small className="max-w-[190px] truncate font-mono text-[11px] text-zinc-500 group-hover:text-primary group-hover:underline">
                              {health.sub}
                            </small>
                          </button>
                        </td>
                        <td>
                          <span className={styles.statusPill} data-status={bundle.status}>
                            {bundle.status}
                          </span>
                        </td>
                        <td data-align="right">
                          <div className={styles.rowActions}>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label="Run health check"
                              data-tip="Run health check"
                              onClick={() => runSingleHealthCheck(bundle.id)}
                            >
                              <AdminIcon name="health" className={cn(opPending && busyBundleId === bundle.id && "animate-pulse")} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                              data-tip={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                              onClick={() => quickToggleStatus(bundle)}
                            >
                              <AdminIcon name={bundle.status === "active" ? "blocked" : "checkCircle"} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              aria-label="Edit bundle"
                              data-tip="Edit bundle"
                              onClick={() => openEditDrawer(bundle)}
                            >
                              <AdminIcon name="pencil" />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label="Delete bundle"
                              data-tip="Delete bundle"
                              onClick={() => setDeletingBundle(bundle)}
                            >
                              <AdminIcon name="trash" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className={styles.tableEmpty}>
                        <AdminIcon name="catalogue" />
                        <strong>No bundles found</strong>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[color:var(--a-border)] md:hidden">
            {visibleBundles.length ? (
              visibleBundles.map((bundle) => {
                const provider = pickOne(bundle.provider);
                const cashbackAmt = Number(bundle.cashback_amount ?? 0);
                const netProfit = bundle.selling_price - (bundle.provider_cost || 0) - cashbackAmt;
                const health = bundleHealthDisplay(bundle);
                return (
                  <div key={bundle.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-[14px] font-semibold text-zinc-900">{bundle.name}</strong>
                        <StatusBadge value={bundle.status} size="sm" />
                        <button
                          type="button"
                          onClick={() => runSingleHealthCheck(bundle.id)}
                          disabled={opPending && busyBundleId === bundle.id}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-80 disabled:opacity-50",
                            health.badgeClass,
                          )}
                        >
                          <span className={cn("size-1.5 rounded-full", health.dotClass)} />
                          {opPending && busyBundleId === bundle.id ? "Checking…" : health.label}
                        </button>
                      </div>
                      <p className="truncate font-mono text-[11.5px] text-zinc-500">
                        {bundle.network?.toUpperCase()} · {provider?.name || "Unlinked"} · Cost {money.format(bundle.provider_cost)}
                      </p>
                      <p className="truncate font-mono text-[11px] text-zinc-500">
                        {money.format(bundle.selling_price)} · {netProfit >= 0 ? `+${money.format(netProfit)}` : money.format(netProfit)} net · {health.sub}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        onClick={() => runSingleHealthCheck(bundle.id)}
                        aria-label="Run health check"
                      >
                        <AdminIcon name="health" className={cn(opPending && busyBundleId === bundle.id && "animate-pulse")} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        onClick={() => quickToggleStatus(bundle)}
                        aria-label={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                      >
                        <AdminIcon name={bundle.status === "active" ? "blocked" : "checkCircle"} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        onClick={() => openEditDrawer(bundle)}
                        aria-label="Edit bundle"
                      >
                        <AdminIcon name="pencil" />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        aria-label="Delete bundle"
                        onClick={() => setDeletingBundle(bundle)}
                      >
                        <AdminIcon name="trash" />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="px-4 py-10 text-center text-[13px] font-medium text-zinc-500">No bundles match filters</div>
            )}
          </div>

          <footer className={styles.workspaceFooter}>
            <span>Showing {visibleBundles.length} of {bundles.length} bundles</span>
          </footer>
        </section>
      ) : null}

      {/* TAB 2: PURCHASES & CONFLICT RESOLUTION */}
      {activeTab === "purchases" ? (
        <section className={styles.workspacePanel}>
          <div className={styles.directoryHeader}>
            <div className={styles.directoryTop}>
              <div className={styles.directoryTitle}>
                <h2>Data orders</h2>
                <span className={styles.countPill}>{recentPurchases.length}</span>
              </div>
              <ExportAction source="service_transactions" />
            </div>
            {purchaseFilter ? <PurchaseStatusFilter filter={purchaseFilter} /> : null}
          </div>

          {/* Desktop Table */}
          <div className={cn(styles.workspaceTableWrap, "hidden md:block")}>
            <table className={styles.workspaceTable}>
              <thead>
                <tr>
                  <th>Recipient & Plan</th>
                  <th>Customer</th>
                  <th>Provider</th>
                  <th data-align="right">Economics</th>
                  <th>Status</th>
                  <th data-align="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentPurchases.length ? (
                  recentPurchases.map((raw) => {
                    const txId = String(raw.id);
                    const status = String(raw.status || "pending");
                    const ref = String(raw.internal_reference || "");
                    const providerRef = typeof raw.provider_reference === "string" ? raw.provider_reference : "";
                    const destination = String(raw.destination || "—");
                    const amount = Number(raw.amount ?? 0);
                    const costAmt = Number(raw.provider_cost ?? 0);
                    const cbAmt = Number(raw.cashback_amount ?? 0);
                    const marginAmt = Number(raw.gross_margin ?? amount - costAmt - cbAmt);
                    const meta = (raw.metadata ?? {}) as Record<string, unknown>;
                    const userRel = pickOne(raw.user as { id?: string; name?: string | null; phone?: string | null; email?: string | null } | null);
                    const providerRel = pickOne(raw.provider as { name?: string } | null);
                    const when = new Date(String(raw.created_at));
                    const isFinal = ["successful", "refunded", "reversed", "cancelled"].includes(status);
                    const customerLabel = userRel?.name || userRel?.email || userRel?.phone || "Customer";

                    return (
                      <tr key={txId}>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong className="font-mono">{destination}</strong>
                            <small className="font-mono">
                              {String(meta.productName || "Data Bundle")} · {ref}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            {userRel?.id ? (
                              <Link href={`/admin/users/${userRel.id}`} className="font-semibold text-zinc-900 hover:text-primary hover:underline">
                                {customerLabel}
                              </Link>
                            ) : (
                              <strong>{customerLabel}</strong>
                            )}
                            <small className="font-mono">
                              {when.toLocaleDateString("en-NG", { day: "numeric", month: "short" })} ·{" "}
                              {when.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong>{providerRel?.name || "Pending route"}</strong>
                            <small className="font-mono">{providerRef || "No vendor ref"}</small>
                          </div>
                        </td>
                        <td data-align="right">
                          <div className={styles.cellValue}>
                            <strong>{money.format(amount)}</strong>
                            <small className="font-mono">
                              Cost {money.format(costAmt)}
                              {cbAmt > 0 ? ` · CB ${money.format(cbAmt)}` : ""} ·{" "}
                              {marginAmt >= 0 ? `+${money.format(marginAmt)}` : money.format(marginAmt)}
                            </small>
                          </div>
                        </td>
                        <td>
                          <StatusBadge value={status} size="sm" />
                        </td>
                        <td data-align="right">
                          <div className={styles.rowActions}>
                            {!isFinal ? (
                              <button
                                type="button"
                                className={styles.iconAction}
                                disabled={opPending && busyTxId === txId}
                                aria-label="Requery provider"
                                data-tip="Requery provider now"
                                onClick={() => quickRequeryTx(txId)}
                              >
                                <AdminIcon name="refresh" className={cn(busyTxId === txId && "animate-spin")} />
                              </button>
                            ) : null}
                            <Link
                              href={`/admin/transactions/${txId}`}
                              className={styles.iconAction}
                              aria-label="Inspect transaction"
                              data-tip="Troubleshoot & resolve"
                            >
                              <AdminIcon name="arrowUpRight" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className={styles.tableEmpty}>
                        <AdminIcon name="transactions" />
                        <strong>No data orders in this view</strong>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[color:var(--a-border)] md:hidden">
            {recentPurchases.length ? (
              recentPurchases.map((raw) => {
                const txId = String(raw.id);
                const status = String(raw.status || "pending");
                const destination = String(raw.destination || "—");
                const amount = Number(raw.amount ?? 0);
                const meta = (raw.metadata ?? {}) as Record<string, unknown>;
                const userRel = pickOne(raw.user as { id?: string; name?: string | null; phone?: string | null; email?: string | null } | null);
                const customerLabel = userRel?.name || userRel?.email || userRel?.phone || "Customer";
                const isFinal = ["successful", "refunded", "reversed", "cancelled"].includes(status);

                return (
                  <div key={txId} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <strong className="truncate text-[13.5px] font-semibold text-zinc-900">{customerLabel}</strong>
                        <StatusBadge value={status} size="sm" />
                      </div>
                      <p className="truncate font-mono text-[11.5px] text-zinc-500">
                        {destination} · {String(meta.productName || "Data Bundle")} · {money.format(amount)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!isFinal ? (
                        <button
                          type="button"
                          className={styles.iconAction}
                          disabled={opPending && busyTxId === txId}
                          onClick={() => quickRequeryTx(txId)}
                          aria-label="Requery provider"
                        >
                          <AdminIcon name="refresh" />
                        </button>
                      ) : null}
                      <Link href={`/admin/transactions/${txId}`} className={styles.iconAction} aria-label="Inspect">
                        <AdminIcon name="arrowUpRight" />
                      </Link>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="px-4 py-10 text-center text-[13px] font-medium text-zinc-500">No data orders yet</div>
            )}
          </div>
        </section>
      ) : null}

      {/* TAB 3: DATA ANALYTICS (30D) */}
      {activeTab === "analytics" ? (
        <div className="space-y-5">
          <StatBand
            stats={[
              { label: "Total orders", value: analytics.totalOrders30d, icon: "transactions", tone: "neutral" },
              { label: "Supplier cost", value: money.format(analytics.supplierCost30d), icon: "provider", tone: "neutral" },
              { label: "Cashback paid", value: money.format(analytics.cashbackCost30d), icon: "gift", tone: "amber" },
              { label: "Promo discounts", value: money.format(analytics.discountCost30d), icon: "coupon", tone: "primary" },
            ]}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className={cn(card, "p-5 sm:p-6")}>
              <SectionTitle title="Performance by Network" count={analytics.byNetwork.length} />
              {analytics.byNetwork.length ? (
                <div className="mt-4 divide-y divide-[color:var(--a-border)]">
                  {analytics.byNetwork.map((row) => {
                    const rate = row.total ? Math.round((row.success / row.total) * 100) : 0;
                    return (
                      <div key={row.network} className="flex items-center justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <strong className="block text-[14px] font-semibold tracking-tight text-zinc-900 uppercase">
                            {row.network}
                          </strong>
                          <span className="font-mono text-[11.5px] text-zinc-500">
                            {row.success}/{row.total} settled · {rate}% success
                          </span>
                        </div>
                        <div className="text-right">
                          <strong className="block text-[14px] font-semibold text-zinc-900 tabular-nums">
                            {money.format(row.revenue)}
                          </strong>
                          <span className="font-mono text-[11.5px] text-emerald-600">
                            +{money.format(row.profit)} net
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-[13px] font-medium text-zinc-500">No 30d network traffic yet</div>
              )}
            </section>

            <section className={cn(card, "p-5 sm:p-6")}>
              <SectionTitle title="Performance by Provider" count={analytics.byProvider.length} />
              {analytics.byProvider.length ? (
                <div className="mt-4 divide-y divide-[color:var(--a-border)]">
                  {analytics.byProvider.map((row) => {
                    const rate = row.total ? Math.round((row.success / row.total) * 100) : 0;
                    return (
                      <div key={row.providerId} className="flex items-center justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <strong className="block truncate text-[14px] font-semibold text-zinc-900">
                            {row.name}
                          </strong>
                          <span className="font-mono text-[11.5px] text-zinc-500">
                            {row.success}/{row.total} orders · {rate}% success
                          </span>
                        </div>
                        <div className="text-right">
                          <strong className="block text-[14px] font-semibold text-zinc-900 tabular-nums">
                            {money.format(row.revenue)}
                          </strong>
                          <span className="font-mono text-[11.5px] text-emerald-600">
                            +{money.format(row.profit)} net
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-[13px] font-medium text-zinc-500">No 30d provider traffic yet</div>
              )}
            </section>
          </div>
        </div>
      ) : null}

      {studioOpen ? (
        <AddDataBundleModal
          providers={providers}
          offers={offers}
          categories={categories}
          onClose={() => setStudioOpen(false)}
          onSaved={(message) => {
            setStudioOpen(false);
            setNotice({ tone: "success", text: message });
            router.refresh();
          }}
        />
      ) : null}

      {/* CENTERED EDIT BUNDLE MODAL */}
      {editingBundle ? (() => {
        const netKey = (editingBundle.network || "mtn").toLowerCase();
        const netStyles: Record<string, { label: string; dot: string; pill: string; tile: string; cardBg: string }> = {
          mtn: {
            label: "MTN",
            dot: "bg-amber-400",
            pill: "border-amber-200 bg-amber-50 text-amber-800",
            tile: "border-amber-200 bg-amber-50 text-amber-700",
            cardBg: "border-amber-200/80 bg-amber-50/35",
          },
          airtel: {
            label: "Airtel",
            dot: "bg-rose-500",
            pill: "border-rose-200 bg-rose-50 text-rose-800",
            tile: "border-rose-200 bg-rose-50 text-rose-700",
            cardBg: "border-rose-200/80 bg-rose-50/35",
          },
          glo: {
            label: "Glo",
            dot: "bg-emerald-500",
            pill: "border-emerald-200 bg-emerald-50 text-emerald-800",
            tile: "border-emerald-200 bg-emerald-50 text-emerald-700",
            cardBg: "border-emerald-200/80 bg-emerald-50/35",
          },
          "9mobile": {
            label: "9mobile",
            dot: "bg-sky-500",
            pill: "border-sky-200 bg-sky-50 text-sky-800",
            tile: "border-sky-200 bg-sky-50 text-sky-700",
            cardBg: "border-sky-200/80 bg-sky-50/35",
          },
        };
        const t = netStyles[netKey] ?? netStyles.mtn;
        const editRetailNum = Math.max(0, Number(editRetail) || 0);
        const editCashbackNum = Math.max(0, Number(editCashback) || 0);
        const editMarginPct = editRetailNum > 0 ? ((editNetProfit / editRetailNum) * 100).toFixed(1) : "0.0";
        const positiveNet = Math.max(0, editNetProfit);
        const splitTotal = Math.max(1, editCost + editCashbackNum + positiveNet);
        const costWidth = (editCost / splitTotal) * 100;
        const cashbackWidth = (editCashbackNum / splitTotal) * 100;
        const profitWidth = (positiveNet / splitTotal) * 100;
        const activeCode = activeEditOffer?.provider_product_code || editingBundle.provider_product_code || "Unlinked";
        const activeSize = activeEditOffer
          ? dataLabel(activeEditOffer)
          : editingBundle.metadata?.data_amount_mb
            ? editingBundle.metadata.data_amount_mb >= 1000
              ? `${editingBundle.metadata.data_amount_mb / 1000}GB`
              : `${editingBundle.metadata.data_amount_mb}MB`
            : "Data";
        const activeValidity = activeEditOffer
          ? getOfferValidity(activeEditOffer).label || editingBundle.validity || "Standard"
          : editingBundle.validity || "Standard";

        return (
          <AdminModal
            title={editingBundle.name}
            eyebrow={`${t.label} · ${activeSize} · ${activeCode}`}
            onClose={() => setEditingBundle(null)}
            width={960}
            flush
          >
            <form
              className="flex max-h-[min(700px,calc(100dvh-96px))] min-h-0 flex-1 flex-col bg-a-surface"
              onSubmit={(event) => {
                event.preventDefault();
                submitEdit(event.currentTarget);
              }}
            >
              <div className="flex-1 space-y-5 overflow-y-auto p-6">
                {/* Top Split: Economics & Diagnostics + Bundle Settings */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Left: Carrier Identity, Economics & Health Diagnostics */}
                  <div className={cn("flex flex-col justify-between gap-4 rounded-[12px] border p-5 lg:col-span-5", t.cardBg)}>
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-[7px] border px-2.5 py-1 text-[11px] font-semibold", t.pill)}>
                            <span className={cn("size-1.5 rounded-full", t.dot)} />
                            {t.label}
                          </span>
                          <span className={cn("inline-flex items-center whitespace-nowrap rounded-[7px] border px-2.5 py-1 font-mono text-[11px] font-bold", t.tile)}>
                            {activeSize}
                          </span>
                          <span className="whitespace-nowrap rounded-[7px] border border-[color:var(--a-border)] bg-a-surface px-2.5 py-1 font-mono text-[11px] font-medium text-zinc-600">
                            {activeValidity}
                          </span>
                        </div>
                        <StatusBadge value={editStatus} size="sm" />
                      </div>

                      <div className="space-y-1.5">
                        <span className="block font-mono text-[10.5px] font-semibold tracking-wider text-zinc-500 uppercase">
                          Customer Price
                        </span>
                        <div className="flex flex-wrap items-baseline justify-between gap-2.5">
                          <strong className="text-[30px] leading-none font-semibold tracking-[-0.03em] text-zinc-950 tabular-nums">
                            {money.format(editRetailNum)}
                          </strong>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 font-mono text-[11.5px] font-semibold tabular-nums",
                              editNetProfit < 0
                                ? "bg-rose-50 text-rose-700"
                                : "bg-emerald-50 text-emerald-700",
                            )}
                          >
                            {editNetProfit >= 0 ? "+" : ""}
                            {money.format(editNetProfit)} ({editMarginPct}%)
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-[10px] border border-[color:var(--a-border)] bg-a-surface p-4">
                      <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full bg-zinc-100">
                        {editCost > 0 ? (
                          <span className="h-full rounded-full bg-zinc-400 transition-all" style={{ width: `${costWidth}%` }} />
                        ) : null}
                        {editCashbackNum > 0 ? (
                          <span className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${cashbackWidth}%` }} />
                        ) : null}
                        {positiveNet > 0 ? (
                          <span className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${profitWidth}%` }} />
                        ) : null}
                      </div>
                      <div className="grid grid-cols-3 gap-3 font-mono">
                        <div className="space-y-0.5">
                          <span className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase">
                            <span className="size-1.5 rounded-full bg-zinc-400" />
                            Cost
                          </span>
                          <span className="block truncate text-[12px] font-semibold text-zinc-800 tabular-nums">
                            {money.format(editCost)}
                          </span>
                        </div>
                        <div className="space-y-0.5">
                          <span className="flex items-center gap-1.5 text-[10px] text-amber-700 uppercase">
                            <span className="size-1.5 rounded-full bg-amber-500" />
                            Cashback
                          </span>
                          <span className="block truncate text-[12px] font-semibold text-amber-700 tabular-nums">
                            {money.format(editCashbackNum)}
                          </span>
                        </div>
                        <div className="space-y-0.5 text-right">
                          <span
                            className={cn(
                              "inline-flex items-center justify-end gap-1.5 text-[10px] uppercase",
                              editNetProfit < 0 ? "text-rose-600" : "text-emerald-700",
                            )}
                          >
                            <span className={cn("size-1.5 rounded-full", editNetProfit < 0 ? "bg-rose-500" : "bg-emerald-500")} />
                            Net
                          </span>
                          <span
                            className={cn(
                              "block truncate text-[12px] font-semibold tabular-nums",
                              editNetProfit < 0 ? "text-rose-600" : "text-emerald-700",
                            )}
                          >
                            {money.format(editNetProfit)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Plan Diagnostics Card */}
                    {(() => {
                      const hMeta = bundleHealthDisplay(editingBundle);
                      const snap = editingBundle.metadata?.health;
                      const detailText = snap?.lastError
                        ? snap.lastError
                        : snap?.catalogueAvailable === true
                          ? "Active in live vendor catalogue"
                          : snap?.catalogueAvailable === false
                            ? "Missing from supplier sync"
                            : hMeta.sub;
                      return (
                        <div className="space-y-2.5 rounded-[10px] border border-[color:var(--a-border)] bg-a-surface p-4">
                          <div className="flex items-center justify-between gap-3">
                            <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[11.5px] font-semibold", hMeta.badgeClass)}>
                              <span className={cn("size-1.5 rounded-full", hMeta.dotClass)} />
                              {hMeta.label}
                            </span>
                            <button
                              type="button"
                              disabled={opPending && busyBundleId === editingBundle.id}
                              onClick={() => runSingleHealthCheck(editingBundle.id)}
                              className="shrink-0 whitespace-nowrap rounded-[8px] border border-primary/20 bg-primary/[0.08] px-3 py-1.5 text-[11.5px] font-semibold text-primary transition hover:bg-primary/[0.14] disabled:opacity-50"
                            >
                              {opPending && busyBundleId === editingBundle.id ? "Checking…" : "Run check"}
                            </button>
                          </div>
                          {detailText ? (
                            <p
                              className={cn(
                                "text-[11.5px] leading-relaxed",
                                snap?.lastError ? "text-rose-700" : "text-zinc-500",
                              )}
                            >
                              {detailText}
                            </p>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Right: Identity, Pricing & Visibility Controls */}
                  <div className="space-y-4 rounded-[12px] border border-a-line bg-a-surface p-5 lg:col-span-7">
                    <input type="hidden" name="status" value={editStatus} />

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                      <div className={cn(styles.fieldGroup, "sm:col-span-7")}>
                        <label className={styles.inputLabel}>Bundle Name</label>
                        <input name="name" defaultValue={editingBundle.name} required />
                      </div>

                      <div className={cn(styles.fieldGroup, "sm:col-span-5")}>
                        <label className={styles.inputLabel}>
                          Duration Group <span className={styles.requiredMark}>*</span>
                        </label>
                        <AdminSelect
                          name="category"
                          variant="compact"
                          defaultValue={editingBundle.metadata?.category || ""}
                          placeholder="Select group"
                          options={categories
                            .filter((c) => !editingBundle.network || c.network_slug.toLowerCase() === editingBundle.network.toLowerCase())
                            .map((c) => ({ value: c.slug, label: c.name }))}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Selling Price</label>
                        <div className="flex h-10 items-center gap-2 rounded-[8px] border border-[color:var(--a-border)] bg-a-surface px-3.5 transition hover:border-zinc-300 focus-within:border-primary/40">
                          <span className="shrink-0 font-mono text-[12px] text-zinc-400">₦</span>
                          <input
                            type="number"
                            min={editCost}
                            step="0.01"
                            value={editRetail}
                            style={{ border: "none", background: "transparent", padding: 0, height: "100%", boxShadow: "none", outline: "none" }}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditRetail(val);
                              if (Number(val) >= editCost) setEditMargin(String(Number(val) - editCost));
                              else setEditMargin("");
                            }}
                            required
                          />
                        </div>
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Markup</label>
                        <div className="flex h-10 items-center gap-2 rounded-[8px] border border-[color:var(--a-border)] bg-a-surface px-3.5 transition hover:border-zinc-300 focus-within:border-primary/40">
                          <span className="shrink-0 font-mono text-[12px] text-zinc-400">₦</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={editMargin}
                            style={{ border: "none", background: "transparent", padding: 0, height: "100%", boxShadow: "none", outline: "none" }}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditMargin(val);
                              if (Number(val) >= 0) setEditRetail(String(editCost + Number(val)));
                            }}
                            placeholder="100"
                          />
                        </div>
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Cashback</label>
                        <div className="flex h-10 items-center gap-2 rounded-[8px] border border-[color:var(--a-border)] bg-a-surface px-3.5 transition hover:border-zinc-300 focus-within:border-primary/40">
                          <span className="shrink-0 font-mono text-[12px] text-zinc-400">₦</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={editCashback}
                            style={{ border: "none", background: "transparent", padding: 0, height: "100%", boxShadow: "none", outline: "none" }}
                            onChange={(e) => setEditCashback(e.target.value)}
                            placeholder="0"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Visibility</label>
                        <div
                          role="radiogroup"
                          aria-label="Publishing status"
                          className="grid h-10 grid-cols-3 gap-1 rounded-[8px] border border-[color:var(--a-border)] bg-zinc-100 p-1"
                        >
                          {(
                            [
                              { value: "active", label: "Live", dot: "bg-emerald-500" },
                              { value: "draft", label: "Draft", dot: "bg-amber-500" },
                              { value: "disabled", label: "Off", dot: "bg-rose-500" },
                            ] as const
                          ).map((opt) => {
                            const selectedOpt = editStatus === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selectedOpt}
                                onClick={() => setEditStatus(opt.value)}
                                className={cn(
                                  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 text-[12px] font-semibold transition-all",
                                  selectedOpt
                                    ? "bg-a-surface text-zinc-950 shadow-xs"
                                    : "text-zinc-500 hover:text-zinc-900",
                                )}
                              >
                                <span className={cn("size-1.5 shrink-0 rounded-full", opt.dot)} />
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Placement</label>
                        <AdminSelect
                          name="placement"
                          variant="compact"
                          defaultValue={editingBundle.placement?.[0]?.surface || "none"}
                          options={[
                            { value: "none", label: "Standard List" },
                            { value: "home_quick", label: "Home Quick Row" },
                            { value: "data_top", label: "Top Picks" },
                            { value: "data_recommended", label: "Recommended" },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Health Mode</label>
                        <AdminSelect
                          variant="compact"
                          value={editHealthOverride}
                          onValueChange={(val) => setEditHealthOverride(val as HealthOverrideMode)}
                          options={[
                            { value: "auto", label: "Auto" },
                            { value: "healthy", label: "Verified" },
                            { value: "advisory", label: "SIM Advisory" },
                            { value: "outage", label: "Unavailable" },
                          ]}
                        />
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.inputLabel}>Badge</label>
                        <input
                          name="badge"
                          defaultValue={editingBundle.placement?.[0]?.badge || ""}
                          placeholder="Hot, Best Value…"
                        />
                      </div>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.inputLabel}>Customer Advisory</label>
                      <input
                        value={editAdvisoryNote}
                        onChange={(e) => setEditAdvisoryNote(e.target.value)}
                        placeholder="Optional advisory note (e.g. Eligible SIMs only)"
                        maxLength={240}
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Side-by-Side Routing Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-3.5 rounded-[12px] border border-a-line bg-zinc-50/60 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                        <span className="size-1.5 rounded-full bg-emerald-500" />
                        Primary Route
                      </span>
                      <span className="rounded-[7px] border border-[color:var(--a-border)] bg-a-surface px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-700 tabular-nums">
                        {money.format(editCost)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
                      <div className={cn(styles.fieldGroup, "sm:col-span-5")}>
                        <label className={styles.inputLabel}>Provider</label>
                        <AdminSelect
                          name="editProvider"
                          variant="compact"
                          value={editProviderId}
                          onValueChange={handleEditProviderChange}
                          options={providers.map((p) => ({
                            value: p.id,
                            label: p.name,
                            description: p.status === "operational" ? "Active" : p.status,
                          }))}
                        />
                      </div>
                      <div className={cn(styles.fieldGroup, "sm:col-span-7")}>
                        <label className={styles.inputLabel}>Plan</label>
                        <AdminSelect
                          name="editOffer"
                          variant="compact"
                          value={editOfferId}
                          searchable
                          searchPlaceholder="Search plan or code..."
                          onValueChange={handleEditOfferChange}
                          options={
                            availableEditOffers.length > 0
                              ? availableEditOffers.map((offer) => ({
                                  value: offer.id,
                                  label: formatOfferOptionLabel(offer),
                                  description: `${money.format(offer.provider_cost)} (${offer.provider_product_code || ""})`,
                                }))
                              : [{ value: "", label: "No available plans" }]
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3.5 rounded-[12px] border border-a-line bg-zinc-50/60 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700">
                        <span className="size-1.5 rounded-full bg-sky-500" />
                        Failover Route
                      </span>
                      {editFallbackProviderId ? (
                        <div className="flex items-center gap-2.5">
                          {activeEditFallbackOffer ? (
                            <span className="rounded-[7px] border border-[color:var(--a-border)] bg-a-surface px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-600 tabular-nums">
                              {money.format(activeEditFallbackOffer.provider_cost)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            className="text-[11px] font-semibold text-zinc-500 transition hover:text-rose-600"
                            onClick={() => {
                              setEditFallbackProviderId("");
                              setEditFallbackOfferId("");
                            }}
                          >
                            Clear
                          </button>
                        </div>
                      ) : (
                        <span className="rounded-[7px] bg-zinc-100 px-2.5 py-1 font-mono text-[10.5px] font-medium text-zinc-500">
                          Optional
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
                      <div className={cn(styles.fieldGroup, "sm:col-span-5")}>
                        <label className={styles.inputLabel}>Provider</label>
                        <AdminSelect
                          name="editFallbackProvider"
                          variant="compact"
                          value={editFallbackProviderId}
                          onValueChange={(val) => {
                            setEditFallbackProviderId(val);
                            setEditFallbackOfferId("");
                          }}
                          placeholder="None"
                          options={[
                            { value: "", label: "None" },
                            ...providers
                              .filter((p) => p.id !== editProviderId)
                              .map((p) => ({ value: p.id, label: p.name, description: p.status })),
                          ]}
                        />
                      </div>
                      <div className={cn(styles.fieldGroup, "sm:col-span-7")}>
                        <label className={styles.inputLabel}>Plan</label>
                        <AdminSelect
                          name="editFallbackOffer"
                          variant="compact"
                          value={editFallbackOfferId}
                          searchable
                          searchPlaceholder="Search fallback plan..."
                          onValueChange={setEditFallbackOfferId}
                          placeholder={editFallbackProviderId ? "Choose fallback plan" : "None"}
                          options={
                            availableEditFallbackOffers.length > 0
                              ? availableEditFallbackOffers.map((offer) => ({
                                  value: offer.id,
                                  label: formatOfferOptionLabel(offer),
                                  description: `${money.format(offer.provider_cost)} (${offer.provider_product_code || ""})`,
                                }))
                              : [{ value: "", label: "None" }]
                          }
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <footer className="flex items-center justify-between gap-4 border-t border-a-line bg-a-surface px-6 py-4">
                <span className="hidden font-mono text-[11px] text-zinc-400 sm:inline">
                  {editStatus === "active"
                    ? "Live on customer app"
                    : editStatus === "disabled"
                      ? "Paused for users"
                      : "Hidden draft"}
                </span>
                <div className="flex items-center gap-2.5 sm:ml-auto">
                  <button
                    type="button"
                    className={button.secondary}
                    onClick={() => setEditingBundle(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={button.primary}
                    disabled={saving}
                  >
                    {saving ? "Saving…" : "Save Changes"}
                  </button>
                </div>
              </footer>
            </form>
          </AdminModal>
        );
      })() : null}

      {deletingBundle ? (
        <AdminConfirm
          title="Delete bundle?"
          body={`${deletingBundle.name} will be permanently deleted. Past purchases are kept.`}
          confirmLabel="Delete"
          pending={opPending}
          onConfirm={() => confirmDelete(deletingBundle)}
          onCancel={() => setDeletingBundle(null)}
        />
      ) : null}
    </div>
  );
}
