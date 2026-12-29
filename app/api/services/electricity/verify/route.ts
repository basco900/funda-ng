import { createClient } from "@/lib/supabase/server";
import { resolveElectricityConfig, normalizeDiscoCode } from "@/lib/services/routing";
import { ProviderRequestError } from "@/lib/test-engine/utils";
import { verifyCustomer } from "@/lib/test-engine/verify-customer";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const rawDisco = String(body.disco || "").trim().toLowerCase();
    const discoCode = normalizeDiscoCode(rawDisco);
    const meterNumber = String(body.meterNumber || "").replace(/[^0-9]/g, "").trim();
    const meterType = (String(body.meterType || "prepaid").toLowerCase() === "postpaid" ? "postpaid" : "prepaid") as "prepaid" | "postpaid";

    if (!discoCode) {
      return Response.json({ error: "Select an electricity distribution company (Disco)." }, { status: 400 });
    }

    if (!meterNumber || meterNumber.length < 8 || meterNumber.length > 16) {
      return Response.json({ error: "Enter a valid 10-13 digit meter or account number." }, { status: 400 });
    }

    const config = await resolveElectricityConfig(discoCode);
    if (!config || !config.isActive) {
      return Response.json({
        error: config?.maintenanceNotice || `${discoCode.toUpperCase()} service is temporarily unavailable for maintenance.`,
      }, { status: 400 });
    }

    const customer = await verifyCustomer({
      service: "electricity",
      provider: config.discoCode,
      number: meterNumber,
      type: meterType,
    });

    return Response.json({
      valid: true,
      meterNumber,
      disco: config.discoCode,
      discoName: config.discoName,
      meterType,
      customerName: customer.name,
      customerAddress: customer.address,
      customerArrears: customer.arrears ?? 0,
      minAmount: config.minPurchaseAmount,
      maxAmount: config.maxPurchaseAmount,
      cashbackPercentage: config.cashbackPercentage,
    });
  } catch (error) {
    if (error instanceof ProviderRequestError) {
      return Response.json({ valid: false, error: error.message }, { status: error.definitive ? 422 : 503 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to verify meter number." },
      { status: 500 },
    );
  }
}

