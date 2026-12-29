import type { PlanHealthSnapshot } from "@/lib/services/plan-health";
import type { PlanReport } from "@/lib/services/plan-report";
import { dataAmountMbFromName, parsePlanValidity } from "@/lib/test-engine/plan-parser";

export const networks = [
  { value: "mtn", label: "MTN", color: "#eab308", fill: "#ffcb05", ink: "#2b2100" },
  { value: "airtel", label: "Airtel", color: "#f43f5e", fill: "#e11d48" },
  { value: "glo", label: "Glo", color: "#10b981", fill: "#0a7f4f" },
  { value: "9mobile", label: "9mobile", color: "#0ea5e9", fill: "#0272b1" },
] as const;

export type Provider = { id: string; name: string; status: string; slug?: string };
export type Offer = {
  id: string;
  provider_id: string;
  network_slug: string | null;
  provider_product_code: string;
  provider_name: string;
  data_amount_mb: number | null;
  validity_label: string | null;
  validity_hours: number | null;
  provider_cost: number;
  is_available: boolean;
  imported_at?: string | null;
  /** False when the supplier lists the plan but has switched it off for Funda's account. */
  on_account?: boolean | null;
  /** False when the supplier is switched off or has no API keys, so no order can reach it. */
  connected?: boolean;
  report?: PlanReport;
};
export type Category = { network_slug: string; slug: string; name: string; sort_order: number };
export type ProductProviderOffer = {
  product_id: string;
  provider_id: string;
  provider_catalogue_item_id: string | null;
  provider_product_code: string;
  provider_cost: number;
  priority: number;
  status: string;
  provider: { id?: string; name: string; slug?: string } | { id?: string; name: string; slug?: string }[] | null;
};
export type Bundle = {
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

export function pickOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/** The plan a bundle sells today, rebuilt from the bundle itself when its supplier no longer lists it. */
export function bundlePlan(bundle: Bundle, offers: Offer[]): Offer {
  const network = (bundle.network ?? "mtn").toLowerCase();
  const providerId = bundle.provider_id ?? pickOne(bundle.provider)?.id ?? "";
  const listed = offers.find(
    (offer) =>
      offer.network_slug === network &&
      offer.provider_id === providerId &&
      offer.provider_product_code === bundle.provider_product_code,
  );
  return (
    listed ?? {
      id: "",
      provider_id: providerId,
      network_slug: network,
      provider_product_code: bundle.provider_product_code ?? "",
      provider_name: bundle.name,
      data_amount_mb: Number(bundle.metadata?.data_amount_mb) || null,
      validity_label: bundle.validity ?? null,
      validity_hours: null,
      provider_cost: Number(bundle.provider_cost) || 0,
      is_available: false,
    }
  );
}

export function offerSizeMb(offer: Offer): number {
  return Number(offer.data_amount_mb ?? dataAmountMbFromName(offer.provider_name) ?? 0);
}

/** The size as customers should read it, so social-only data is never sold as normal data. */
export function bundleSizeLabel(offer: Offer): string {
  return isSocialOnly(offer.provider_name) ? `${dataLabel(offer)} Social` : dataLabel(offer);
}

export function dataLabel(offer: Offer): string {
  return sizeLabel(offerSizeMb(offer));
}

function sizeLabel(mb: number): string {
  if (mb >= 1_000_000) return `${mb / 1_000_000}TB`;
  if (mb) {
    if (mb >= 1024 && mb % 1024 === 0 && mb % 1000 !== 0) return `${mb / 1024}GB`;
    return mb >= 1000 ? `${mb / 1000}GB` : `${mb}MB`;
  }
  return "Plan";
}

export function getOfferValidity(offer: Offer): { label: string; hours: number | null } {
  if (offer.validity_label && offer.validity_label.trim()) {
    return { label: offer.validity_label.trim(), hours: offer.validity_hours };
  }
  const parsed = parsePlanValidity(offer.provider_name);
  if (parsed.label) {
    return { label: parsed.label, hours: parsed.hours };
  }
  if (offer.validity_hours) {
    const days = Math.round(offer.validity_hours / 24);
    return { label: days === 1 ? "1 Day" : `${days} Days`, hours: offer.validity_hours };
  }
  return { label: "", hours: null };
}

export function parseSearchTokens(query: string): string[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const regex = /["'“‘]([^"'“”‘’]+)["'”’]|([^\s"'“”‘’]+)/g;
  const tokens: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const token = (match[1] || match[2] || "").trim();
    if (token) tokens.push(token);
  }
  if (tokens.length === 0) {
    return normalized
      .replace(/["'“”‘’]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }
  return tokens;
}

export function buildOfferSearchIndex(offer: Offer): string {
  const mb = offer.data_amount_mb ?? dataAmountMbFromName(offer.provider_name);
  const sizeGb = mb ? `${mb / 1000}gb` : "";
  const sizeMb = mb ? `${mb}mb` : "";
  const sizeText = dataLabel(offer).toLowerCase();
  const { label: validityLabel, hours: validityHours } = getOfferValidity(offer);
  const days = validityHours ? Math.round(validityHours / 24) : null;
  const daysStr = days ? `${days} days ${days}days ${days}d ${days} day ${days}-day` : "";
  const periodStr =
    days === 1
      ? "daily 24h 24 hours 1day 1 day"
      : days === 7
        ? "weekly 7days 7 days 7 day"
        : days === 30 || days === 31
          ? "monthly 30days 30 days 30 day"
          : "";
  return `${offer.provider_name} ${offer.provider_product_code} ${sizeText} ${sizeGb} ${sizeMb} ${validityLabel} ${daysStr} ${periodStr} ${offer.provider_cost}`.toLowerCase();
}

const planTypes: Array<[RegExp, string]> = [
  // Sold and switched off separately from ordinary corporate gifting.
  [/corporate gifting 2\b/i, "Corporate Gifting 2"],
  [/corporate/i, "Corporate Gifting"],
  [/sme/i, "SME"],
  [/gifting/i, "Direct Gifting"],
  [/awoof/i, "Awoof Promo"],
  [/coupon/i, "Data Coupon"],
  [/data\s*share/i, "Data Share"],
];

const socialApps = /\b(whatsapp|social|instagram|tiktok|youtube|facebook|opera|ayoba)\b|\b(ig|tt|yt|fb)\/(ig|tt|yt|fb)\b/i;

/** Data that works only in social apps. Normal plans that add a social bonus do not count. */
function isSocialOnly(name: string): boolean {
  return socialApps.test(name.split(/\b(?:bonus|free|get)\b|\+/i)[0]);
}

function knownPlanType(name: string): string | undefined {
  if (isSocialOnly(name)) return "Social";
  return planTypes.find(([pattern]) => pattern.test(name))?.[1];
}

export function offerPlanType(offer: Offer): string {
  const raw = offer.provider_name || "";
  const known = knownPlanType(raw);
  return known === "Corporate Gifting" && /sme2/i.test(raw)
    ? "Corporate Gifting (SME2)"
    : known || raw.replace(/\s*-\s*\d+.*MB.*/i, "").trim() || "Data Plan";
}

export function formatOfferOptionLabel(offer: Offer): string {
  const size = dataLabel(offer);
  const { label: validity } = getOfferValidity(offer);
  const planType = offerPlanType(offer);
  const repeatsValidity = validity && planType.toLowerCase().includes(validity.toLowerCase());
  return validity && !repeatsValidity ? `${size} · ${planType} (${validity})` : `${size} · ${planType}`;
}

const offPeakPlan = /\b(night|midnight|weekend)\b/i;

export type OfferFacets = { size: string; type: string; duration: string };

export function offerFacets(offer: Offer): OfferFacets {
  const name = offer.provider_name || "";
  const mb = offerSizeMb(offer);
  const { label, hours } = getOfferValidity(offer);
  return {
    size: mb > 0 ? sizeLabel(mb) : "Unspecified",
    type: knownPlanType(name) ?? "Other",
    duration: offPeakPlan.test(label)
      ? "Night & Weekend"
      : !hours
        ? "Unspecified"
        : hours <= 48
          ? "Daily"
          : hours <= 14 * 24
            ? "Weekly"
            : hours <= 45 * 24
              ? "Monthly"
              : "Long Term",
  };
}

/** Sizes such as "1gb" match exactly, so they never return 11GB; other terms match anywhere. */
export function matchesOfferSearch(offer: Offer, query: string): boolean {
  const terms = parseSearchTokens(query.replace(/(\d)\s+(mb|gb|tb)\b/gi, "$1$2"));
  if (!terms.length) return true;
  const index = buildOfferSearchIndex(offer);
  return terms.every((term) =>
    /^\d+(\.\d+)?(mb|gb|tb)$/.test(term)
      ? sizeLabel(dataAmountMbFromName(term) ?? 0) === dataLabel(offer)
      : index.includes(term),
  );
}

/** Whether orders for this plan can reach a supplier that still sells it to Funda. */
export function isSellable(offer: Offer): boolean {
  return offer.connected !== false && offer.on_account !== false;
}

export type PlanStatus = { tone: "good" | "warn" | "bad" | "none"; icon: string; label: string };

/** Whether a plan is likely to deliver, from the supplier's own switch and Funda's past orders. */
export function planStatus(offer: Offer): PlanStatus {
  const { on_account: onAccount, report } = offer;
  if (offer.connected === false) return { tone: "bad", icon: "close", label: "Not Connected" };
  if (onAccount === false) return { tone: "bad", icon: "close", label: "Switched Off" };
  if (report?.typeRefusal) return { tone: "bad", icon: "close", label: "Refused" };
  if (report?.last && !report.last.delivered) return { tone: "warn", icon: "alert", label: "Last Failed" };
  if (report?.last) return { tone: "good", icon: "check", label: "Delivered" };
  return { tone: "none", icon: "more", label: "Untested" };
}
