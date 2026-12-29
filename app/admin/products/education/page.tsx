import type { ComponentProps } from "react";
import { requireAdminPermission } from "../../../../lib/admin/auth";
import { resolveCustomerMap } from "../../../../lib/admin/customer-directory";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { loadServicePurchases, purchaseStatusFrom } from "../../../../lib/admin/purchases";
import EducationWorkspace from "./education-workspace";
import { isVendorId } from "@/lib/services/supplier-status";

type TransactionRecord = ComponentProps<typeof EducationWorkspace>["recentTransactions"][number];

export const dynamic = "force-dynamic";

export default async function AdminEducationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPermission("products.view");
  const purchaseStatus = purchaseStatusFrom(await searchParams);
  const client = createAdminClient();

  const [
    { data: educationConfigs },
    { data: educationPackages },
    { data: providers },
    { rows: recentEducationTx, filter: purchaseFilter },
  ] = await Promise.all([
    client
      .from("education_configs")
      .select("*")
      .order("exam_body", { ascending: true }),
    client
      .from("education_packages")
      .select("*")
      .order("sort_order", { ascending: true }),
    client
      .from("provider_registry")
      .select("id, name, slug, status")
      .order("name"),
    loadServicePurchases({ serviceTypes: ["education"], select: "id, user_id, internal_reference, provider_reference, destination, amount, status, service_type, metadata, created_at", status: purchaseStatus, limit: 20 }),
  ]);

  const customerMap = await resolveCustomerMap(
    client,
    recentEducationTx.map((row) => (typeof row.user_id === "string" ? row.user_id : null)),
  );
  const normalizedTx = (recentEducationTx as Array<TransactionRecord & { user_id?: string }>).map((t) => {
    const resolved = t.user_id ? customerMap.get(t.user_id) : undefined;
    return {
      ...t,
      user: resolved ? { id: resolved.id, name: resolved.name, phone: resolved.phone, email: resolved.email } : null,
    };
  });

  return (
    <EducationWorkspace
      educationConfigs={educationConfigs ?? []}
      educationPackages={educationPackages ?? []}
      providers={(providers ?? []).filter((provider) => isVendorId(provider.slug))}
      recentTransactions={normalizedTx}
      purchaseFilter={purchaseFilter}
    />
  );
}

