import { after } from "next/server";
import { enqueueAdminJob } from "@/lib/admin/jobs";
import { requeryProviderTransaction } from "@/lib/admin/providers";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAbsWebhook } from "@/lib/test-engine/vendors/absvendor";

export const runtime = "nodejs";

const orderEvents = new Set(["transaction.settled", "transaction.failed", "refund.issued"]);

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifyAbsWebhook(rawBody, request.headers.get("x-abs-timestamp"), request.headers.get("x-abs-signature"))) {
    return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: { event?: string; data?: { order_id?: string } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const orderId = event.data?.order_id;
  if (!orderId || !orderEvents.has(event.event ?? "")) return Response.json({ received: true });

  // Orders bought directly on ABS Vendor, and orders already settled at checkout, match nothing.
  const { data: transaction, error } = await createAdminClient()
    .from("service_transactions")
    .select("id,provider:provider_registry!inner(slug)")
    .eq("provider_reference", orderId)
    .eq("provider.slug", "absvendor")
    .in("status", ["pending", "processing"])
    .limit(1)
    .maybeSingle();
  if (error) return Response.json({ error: "Order lookup failed." }, { status: 500 });

  if (transaction) {
    const delivery = request.headers.get("x-abs-delivery") ?? orderId;
    // The event is only a prompt: the outcome always comes from asking ABS Vendor directly.
    after(async () => {
      try {
        await requeryProviderTransaction(transaction.id);
      } catch {
        await enqueueAdminJob("provider.requery", { transactionId: transaction.id }, `provider.requery:${transaction.id}:${delivery}`);
      }
    });
  }
  return Response.json({ received: true });
}
