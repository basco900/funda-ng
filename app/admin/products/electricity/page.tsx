import type { ComponentProps } from "react";
import { requireAdminPermission } from "../../../../lib/admin/auth";
import { resolveCustomerMap } from "../../../../lib/admin/customer-directory";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { loadServicePurchases, purchaseStatusFrom } from "../../../../lib/admin/purchases";
import ElectricityWorkspace from "./electricity-workspace";

type TransactionRecord = ComponentProps<typeof ElectricityWorkspace>["recentTransactions"][number];

export const dynamic = "force-dynamic";

export default async function AdminElectricityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPermission("products.view");
  const purchaseStatus = purchaseStatusFrom(await searchParams);
  const client = createAdminClient();

  const [
    { data: discoConfigs },
    { data: providers },
    { rows: recentElectricityTx, filter: purchaseFilter },
  ] = await Promise.all([
    client
      .from("electricity_disco_configs")
      .select("*")
      .order("disco_name", { ascending: true }),
    client
      .from("provider_registry")
      .select("id, name, slug, status")
      .order("name"),
    loadServicePurchases({ serviceTypes: ["electricity"], select: "id, user_id, internal_reference, provider_reference, destination, amount, status, service_type, metadata, created_at", status: purchaseStatus, limit: 20 }),
  ]);

  const customerMap = await resolveCustomerMap(
    client,
    recentElectricityTx.map((row) => (typeof row.user_id === "string" ? row.user_id : null)),
  );
  const normalizedTx = (recentElectricityTx as Array<TransactionRecord & { user_id?: string }>).map((t) => {
    const resolved = t.user_id ? customerMap.get(t.user_id) : undefined;
    return {
      ...t,
      user: resolved ? { id: resolved.id, name: resolved.name, phone: resolved.phone, email: resolved.email } : null,
    };
  });

  return (
    <ElectricityWorkspace
      discoConfigs={discoConfigs ?? []}
      providers={providers ?? []}
      recentTransactions={normalizedTx}
      purchaseFilter={purchaseFilter}
    />
  );
}
