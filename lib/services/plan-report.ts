import "server-only";

import { createAdminClient } from "../supabase/admin";
import { classifyVendorError, isRouteOff } from "./plan-health";

/** What Funda's own orders say about a supplier plan. */
export type PlanReport = {
  delivered: number;
  failed: number;
  last: { delivered: boolean; at: string; error: string | null } | null;
  /** Set while the supplier is refusing every plan of this type. */
  typeRefusal: string | null;
};

type ReportOffer = {
  id: string;
  provider_id: string;
  network_slug: string | null;
  provider_product_code: string;
  plan_type?: unknown;
};

/** Adds a report to each offer that has order history. Reads saved orders only, never the supplier. */
export async function withPlanReports<T extends ReportOffer>(offers: T[]): Promise<Array<T & { report?: PlanReport }>> {
  const { data } = await createAdminClient()
    .from("provider_attempts")
    .select("provider_id,outcome,response_redacted,created_at,transaction:service_transactions!inner(service_type,metadata)")
    .eq("transaction.service_type", "data")
    .in("outcome", ["successful", "failed"])
    .order("created_at", { ascending: false })
    .limit(1000);

  const planKey = (providerId: unknown, code: unknown) => `${providerId}:${code}`;
  const typeKey = (offer: ReportOffer) => `${offer.provider_id}:${offer.network_slug}:${offer.plan_type}`;
  const typeByPlan = new Map(
    offers.filter((offer) => offer.plan_type).map((offer) => [planKey(offer.provider_id, offer.provider_product_code), typeKey(offer)]),
  );
  const reports = new Map<string, PlanReport>();
  // Newest first, so the first result seen for a type is its current state.
  const typeState = new Map<string, string | null>();

  for (const attempt of data ?? []) {
    const response = (attempt.response_redacted ?? {}) as { productCode?: string; error?: string };
    const transaction = (Array.isArray(attempt.transaction) ? attempt.transaction[0] : attempt.transaction) as {
      metadata: { productCode?: string } | null;
    };
    const code = response.productCode ?? transaction?.metadata?.productCode;
    if (!code) continue;
    const delivered = attempt.outcome === "successful";
    const error = delivered ? null : (response.error ?? null);
    // An empty supplier wallet says nothing about the plan itself.
    if (error && classifyVendorError(error).kind === "provider_wallet_sim") continue;

    const key = planKey(attempt.provider_id, code);
    const type = typeByPlan.get(key);
    if (type && !typeState.has(type)) {
      if (delivered) typeState.set(type, null);
      else if (isRouteOff(error, attempt.created_at)) typeState.set(type, error);
    }
    const report = reports.get(key) ?? { delivered: 0, failed: 0, last: null, typeRefusal: null };
    if (delivered) report.delivered += 1;
    else report.failed += 1;
    report.last ??= { delivered, at: String(attempt.created_at), error };
    reports.set(key, report);
  }

  return offers.map((offer) => {
    const report = reports.get(planKey(offer.provider_id, offer.provider_product_code));
    const typeRefusal = typeState.get(typeKey(offer)) ?? null;
    if (!report && !typeRefusal) return offer;
    return { ...offer, report: { ...(report ?? { delivered: 0, failed: 0, last: null }), typeRefusal } };
  });
}
