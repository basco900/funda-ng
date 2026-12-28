import "server-only";

import type { User } from "@supabase/supabase-js";
import type { createAdminClient } from "../supabase/admin";

type AdminSupabaseClient = ReturnType<typeof createAdminClient>;

export type ResolvedCustomer = {
  id: string;
  name: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  initials: string;
};

type ProfileNameRow = {
  id: string;
  full_name?: string | null;
  display_name?: string | null;
};

type VirtualAccountNameRow = {
  user_id: string;
  account_name?: string | null;
};

const GENERIC_NAMES = new Set(["funda customer", "customer", "unnamed customer"]);

function cleanName(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || GENERIC_NAMES.has(trimmed.toLowerCase())) return "";
  return trimmed;
}

export function customerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  const single = parts[0] ?? "";
  if (single.includes("@")) return single.slice(0, 2).toUpperCase();
  return (single.slice(0, 2) || "U").toUpperCase();
}

export function metadataCustomerName(user: User | null | undefined): string {
  if (!user) return "";
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const direct =
    cleanName(meta.full_name) ||
    cleanName(meta.name) ||
    cleanName(meta.display_name);
  if (direct) return direct;
  const combined = [cleanName(meta.first_name), cleanName(meta.last_name)].filter(Boolean).join(" ").trim();
  return cleanName(combined);
}

export function resolveCustomerDisplay(params: {
  id: string;
  profile?: ProfileNameRow | null;
  authUser?: User | null;
  virtualAccountName?: string | null;
}): ResolvedCustomer {
  const { id, profile, authUser, virtualAccountName } = params;
  const email = authUser?.email?.trim() || null;
  const phone = authUser?.phone?.trim() || null;
  const contact = email || phone || null;

  const humanName =
    cleanName(profile?.full_name) ||
    cleanName(profile?.display_name) ||
    metadataCustomerName(authUser) ||
    cleanName(virtualAccountName);

  const name = humanName || email || phone || `User ${id.slice(0, 6)}`;

  return {
    id,
    name,
    contact,
    email,
    phone,
    initials: customerInitials(humanName || email || phone || id),
  };
}

/**
 * Batch-resolves customer display names, emails, and phones across profiles,
 * auth.users metadata, and dedicated virtual account names so admin tables never
 * fall back to raw UUID fragments when customer details exist.
 */
export async function resolveCustomerMap(
  client: AdminSupabaseClient,
  userIds: Array<string | null | undefined>,
): Promise<Map<string, ResolvedCustomer>> {
  const uniqueIds = [...new Set(userIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))];
  const map = new Map<string, ResolvedCustomer>();
  if (uniqueIds.length === 0) return map;

  const authTargetIds = uniqueIds.slice(0, 50);

  const [profilesResult, vaResult, authResults] = await Promise.all([
    client.from("profiles").select("id, full_name, display_name").in("id", uniqueIds),
    client.from("user_virtual_accounts").select("user_id, account_name").in("user_id", uniqueIds),
    Promise.allSettled(authTargetIds.map((id) => client.auth.admin.getUserById(id))),
  ]);

  const profileMap = new Map<string, ProfileNameRow>();
  for (const row of (profilesResult.data ?? []) as ProfileNameRow[]) {
    profileMap.set(row.id, row);
  }

  const vaMap = new Map<string, string>();
  if (!vaResult.error) {
    for (const row of (vaResult.data ?? []) as VirtualAccountNameRow[]) {
      if (row.account_name) vaMap.set(row.user_id, row.account_name);
    }
  }

  const authMap = new Map<string, User>();
  authResults.forEach((result, index) => {
    if (result.status === "fulfilled" && !result.value.error && result.value.data?.user) {
      authMap.set(authTargetIds[index], result.value.data.user);
    }
  });

  for (const id of uniqueIds) {
    map.set(
      id,
      resolveCustomerDisplay({
        id,
        profile: profileMap.get(id),
        authUser: authMap.get(id),
        virtualAccountName: vaMap.get(id),
      }),
    );
  }

  return map;
}
