import { PaymentCustomerError, getUserVirtualAccount, requestUserVirtualAccount } from "@/lib/payments/bachs";
import { toCustomerVirtualAccount } from "@/lib/payments/virtual-account-state";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };
const namePattern = /^\p{L}[\p{L}\p{M}'’. -]{1,59}$/u;

const rejected = (error: string, status = 400) => Response.json({ error }, { status, headers: noStore });

// Provider and configuration details stay in server logs, never in the response.
function failure(error: unknown, fallback: string) {
  if (error instanceof PaymentCustomerError) return rejected(error.message);
  console.error("Virtual account request failed", error instanceof Error ? error.message : error);
  return rejected(fallback, 502);
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return rejected("Authentication required.", 401);

    const row = await getUserVirtualAccount(user.id);
    const [{ data: wallet }, { data: notifications }] = await Promise.all([
      supabase.from("wallets").select("available_balance").eq("user_id", user.id).maybeSingle(),
      createAdminClient()
        .from("user_notifications")
        .select("id, title, body, kind, read_at, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(35),
    ]);

    return Response.json(
      {
        virtualAccount: toCustomerVirtualAccount(row),
        balance: Number(wallet?.available_balance ?? 0),
        notifications: notifications ?? [],
      },
      { headers: noStore },
    );
  } catch (error) {
    return failure(error, "Could not load your funding account right now.");
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return rejected("Authentication required.", 401);
    if (!user.email) return rejected("Add an email address to your profile first.");

    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const field = (name: string) => (typeof body[name] === "string" ? body[name].trim().replace(/\s+/g, " ") : "");
    const firstName = field("firstName");
    const lastName = field("lastName");
    const bvn = field("bvn");
    if (!namePattern.test(firstName) || !namePattern.test(lastName)) return rejected("Enter your first and last name.");
    if (!/^\d{11}$/.test(bvn)) return rejected("Enter a valid 11-digit BVN.");

    const row = await requestUserVirtualAccount({ userId: user.id, email: user.email, firstName, lastName, bvn });
    return Response.json({ virtualAccount: toCustomerVirtualAccount(row) }, { headers: noStore });
  } catch (error) {
    return failure(error, "Could not set up your account number right now. Please try again shortly.");
  }
}
