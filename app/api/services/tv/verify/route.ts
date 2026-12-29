import { createClient } from "@/lib/supabase/server";
import { resolveCableTvConfig } from "@/lib/services/routing";
import { ProviderRequestError } from "@/lib/test-engine/utils";
import { verifyCustomer } from "@/lib/test-engine/verify-customer";

export const runtime = "nodejs";

// In-memory rate limiting map: 20 verifications per user/IP per 5 minutes to prevent card enumeration
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(identifier: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(identifier);
  if (!entry || entry.resetAt < now) {
    rateLimitMap.set(identifier, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 20) {
    return false;
  }
  entry.count += 1;
  return true;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    const rateKey = `tv_verify:${user.id}`;
    if (!checkRateLimit(rateKey)) {
      return Response.json(
        { error: "Too many verification requests. Please wait a few moments before trying again." },
        { status: 429 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const operator = String(body.operator || "").trim().toLowerCase();
    const smartcardNumber = String(body.smartcardNumber || "").replace(/[^0-9A-Za-z]/g, "").trim();

    if (!operator || !["dstv", "gotv", "startimes", "showmax"].includes(operator)) {
      return Response.json({ error: "Select a valid TV operator (DStv, GOtv, StarTimes, or Showmax)." }, { status: 400 });
    }

    if (!smartcardNumber || smartcardNumber.length < 5 || smartcardNumber.length > 25) {
      return Response.json({ error: "Enter a valid Smartcard / IUC / Account number." }, { status: 400 });
    }

    const config = await resolveCableTvConfig(operator);
    if (!config || !config.isActive) {
      return Response.json(
        { error: config?.maintenanceNotice || `${operator.toUpperCase()} service is temporarily offline for maintenance.` },
        { status: 400 },
      );
    }

    const customer = await verifyCustomer({ service: "tv", provider: operator, number: smartcardNumber });

    return Response.json({
      valid: true,
      operator: config.operatorCode,
      operatorName: config.operatorName,
      smartcardNumber,
      customerName: customer.name,
      customerNumber: customer.customerNumber ?? smartcardNumber,
      currentBouquet: customer.currentBouquet,
      renewalAmount: customer.renewalAmount,
      dueDate: customer.dueDate,
      convenienceFee: config.convenienceFee,
      cashbackPercentage: config.cashbackPercentage,
    });
  } catch (error) {
    if (error instanceof ProviderRequestError) {
      return Response.json({ valid: false, error: error.message }, { status: error.definitive ? 422 : 503 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to verify smartcard number." },
      { status: 500 },
    );
  }
}

