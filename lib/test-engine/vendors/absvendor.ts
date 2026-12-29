import { createHmac, timingSafeEqual } from "node:crypto";
import type { DataPlan, NetworkId, PurchaseInput, PurchaseResult, VerifiedCustomer, VtuVendor } from "../types";
import { ProviderRequestError, normalizePhone, providerMessage } from "../utils";

function configuration() {
  const base = process.env.ABS_VENDOR_BASE_URL || process.env.ABSVENDOR_BASE_URL || "https://absvendor.com";
  const key = process.env.ABS_VENDOR_API_KEY || process.env.ABSVENDOR_API_KEY;
  if (!key) throw new Error("ABS Vendor API key is not configured.");
  return { base: base.replace(/\/$/, ""), key };
}

async function call(path: string, init?: RequestInit, timeoutMs = 30_000) {
  const { base, key } = configuration();
  const fullUrl = path.startsWith("http") ? path : `${base}${path}`;
  const response = await fetch(fullUrl, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      ...init?.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = providerMessage(payload, `ABS Vendor returned HTTP ${response.status}.`);
    throw new ProviderRequestError(message, response.status >= 400 && response.status < 500);
  }
  return payload;
}

const networkIds: Record<NetworkId, string> = {
  mtn: "MTN56TFD",
  airtel: "AIRYU78TFD",
  glo: "GLO536TFD",
  "9mobile": "9MOB67YT",
};

// Airtime and data use different network IDs.
const airtimeNetworkIds: Record<NetworkId, string> = {
  mtn: "MTNAIR6TFD",
  airtel: "AIR67YDCFD",
  glo: "GLOT66TFD",
  "9mobile": "9MOB67YT",
};

const electricityIds: Record<string, { prepaid: string; postpaid: string }> = {
  aedc: { prepaid: "LDQ2H9HK", postpaid: "0FZ266CZ" },
  aple: { prepaid: "I23Q4UWI", postpaid: "ZOIBQN9Q" },
  bedc: { prepaid: "CC0LIHJN", postpaid: "EFHOJ0LH" },
  eedc: { prepaid: "EGUVYNKL", postpaid: "W2UJTYP9" },
  ekedc: { prepaid: "5UHP1CR8", postpaid: "JNKM13V7" },
  ibedc: { prepaid: "QCL92BJO", postpaid: "J46XYS0I" },
  ikedc: { prepaid: "4XDAASUC", postpaid: "BI6JGLT9" },
  jed: { prepaid: "GATS29O5", postpaid: "SDA18549" },
  kaedco: { prepaid: "64W3K6RS", postpaid: "N1IV0W3N" },
  kedco: { prepaid: "K1YPMOZ2", postpaid: "A80NFKUE" },
  phed: { prepaid: "FNKKU4Z4", postpaid: "0P0ZVZGM" },
  yedc: { prepaid: "TB18B9YS", postpaid: "SQZ7AYUU" },
};

const minElectricityAmount = 1000;

/** Looks up a meter's owner. Throws unless ABS Vendor returns a real name. */
export async function verifyAbsMeter(disco: string, meterNumber: string, meterType: string): Promise<VerifiedCustomer> {
  const unavailable = () => new ProviderRequestError("We can't verify numbers right now. Please try again later.");
  const provider = electricityIds[disco]?.[meterType === "postpaid" ? "postpaid" : "prepaid"];
  if (!provider) throw unavailable();

  const { base, key } = configuration();
  const form = new FormData();
  form.set("meter_number", meterNumber);
  form.set("provider_tid", provider);
  let payload: { status?: boolean; text?: string; data?: Record<string, unknown> };
  try {
    const response = await fetch(`${base}/api/user/transaction/validate_meter.php`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      cache: "no-store",
      signal: AbortSignal.timeout(35_000),
    });
    payload = await response.json();
  } catch {
    throw unavailable();
  }

  if (payload.status !== true) {
    if (/invalid (account|meter)/i.test(payload.text ?? "")) {
      throw new ProviderRequestError("We couldn't verify this number. Check it and try again.", true);
    }
    throw unavailable();
  }
  const data = payload.data ?? {};
  const name = String(data.customer_name ?? data.Customer_Name ?? data.name ?? "").trim();
  const address = String(data.customer_address ?? data.address ?? data.Address ?? "").trim();
  if (!name) {
    console.warn("ABS Vendor verified a meter without a name. Fields:", Object.keys(data).join(", "));
    throw unavailable();
  }
  return { name: name.toUpperCase(), address: address || undefined };
}

type OrderPayload = Record<string, unknown>;

// ABS: only "successful" is delivered; "failed" and "Refund" both mean our wallet got the money back.
function orderResult(payload: OrderPayload, reference: string): PurchaseResult {
  const state = String(payload.Status ?? payload.status ?? "").toLowerCase();
  let status: PurchaseResult["status"] =
    state === "successful" || state === "success" ? "successful" : state === "failed" || state === "refund" ? "failed" : "pending";
  if (status === "successful" && payload.processing === true) status = "pending";
  const orderId = payload.ident ?? payload.orderid;
  return {
    status,
    reference,
    providerReference: orderId ? String(orderId) : undefined,
    message: providerMessage({ message: payload.api_response ?? payload.message }, `ABS Vendor order ${status}.`),
    token: payload.token ? String(payload.token) : undefined,
    units: payload.units ? String(payload.units) : undefined,
    raw: payload,
  };
}

function orderRequest(input: PurchaseInput): { path: string; order: Record<string, unknown> } {
  if (input.type === "data" && input.network && input.planId) {
    return {
      path: "data.php",
      order: { network: networkIds[input.network], plan: input.planId, mobile_number: normalizePhone(input.phone) },
    };
  }
  if (input.type === "airtime" && input.mode !== "epin" && input.network) {
    return {
      path: "topup.php",
      order: { network: airtimeNetworkIds[input.network], mobile_number: normalizePhone(input.phone), amount: input.amount },
    };
  }
  const provider = input.type === "electricity" && electricityIds[input.disco ?? ""]?.[input.meterType ?? "prepaid"];
  if (provider) {
    if (input.amount < minElectricityAmount) {
      throw new ProviderRequestError("The minimum electricity purchase is ₦1,000 right now.", true);
    }
    return { path: "electricity.php", order: { provider_tid: provider, meter_number: input.meterNumber, amount: input.amount } };
  }
  // ABS documents no order format for exam PINs or TV, and no PIN format for vouchers.
  throw new ProviderRequestError("This service is temporarily unavailable.", true);
}

const maxWebhookAgeSeconds = 300;

/** Checks the X-ABS-Signature header: HMAC-SHA256 over "timestamp.rawBody". */
export function verifyAbsWebhook(rawBody: string, timestamp: string | null, signature: string | null) {
  const secret = process.env.ABS_VENDOR_WEBHOOK_SECRET;
  if (!secret || !timestamp || !signature) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > maxWebhookAgeSeconds) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`);
  const sent = Buffer.from(signature);
  return expected.length === sent.length && timingSafeEqual(expected, sent);
}

export const absvendor: VtuVendor = {
  id: "absvendor",
  services: ["data", "airtime", "electricity"],
  isConfigured: () => {
    // Sandbox orders deliver nothing, so they must never be sold to real customers.
    if (process.env.NODE_ENV === "production" && process.env.ABS_VENDOR_SANDBOX === "true") return false;
    return Boolean(process.env.ABS_VENDOR_API_KEY || process.env.ABSVENDOR_API_KEY);
  },

  async getDataPlans(network: NetworkId): Promise<DataPlan[]> {
    const payload = await call("/api/partner/v1/data_plans.php");
    const list = Array.isArray(payload) ? payload : (payload.plans || payload.data || []);
    const targetNetworkId = networkIds[network];

    return list
      .filter((item: any) => {
        // FibreX is delivered to an FN account number, not the phone number customers enter.
        if (/fibrex/i.test(String(item.plan_name || item.name || ""))) return false;
        const itemNetId = String(item.network_id || "");
        const itemNetName = String(item.plan_network || item.network || "").toLowerCase();
        return itemNetId === targetNetworkId || itemNetName.includes(network.toLowerCase());
      })
      .map((item: any) => ({
        id: String(item.id || item.plan_id),
        name: String(item.plan_name || item.name || `${network.toUpperCase()} Data`),
        amount: parseFloat(item.plan_amount || item.price || item.amount || "0"),
        network,
        vendor: "absvendor" as const,
        validity: item.validity || (item.validity_type ? `${item.validity_type}` : "30 days"),
        raw: item,
      }));
  },

  async purchase(input: PurchaseInput): Promise<PurchaseResult> {
    const { path, order } = orderRequest(input);
    // ABS waits about a minute for the provider, and asks for at least 90 seconds here.
    const payload = await call(
      `/api/partner/v1/${path}`,
      {
        method: "POST",
        body: JSON.stringify({
          ...order,
          request_id: input.reference,
          sandbox: process.env.ABS_VENDOR_SANDBOX === "true",
          ...(process.env.ABS_VENDOR_PIN ? { pin: process.env.ABS_VENDOR_PIN } : {}),
        }),
      },
      90_000,
    );

    const result = orderResult(payload, input.reference);
    if (result.status === "failed") throw new ProviderRequestError(result.message, true);
    // A prepaid meter is only served once its token exists.
    if (input.type === "electricity" && input.meterType !== "postpaid" && !result.token) result.status = "pending";
    return result;
  },

  async getAccount() {
    const payload = await call("/api/partner/v1/user.php");
    return { balance: Number(payload.wallet_balance) };
  },

  async requery(reference: string): Promise<PurchaseResult> {
    const lookup = (field: "ident" | "request_id") =>
      call(`/api/partner/v1/transaction.php?${field}=${encodeURIComponent(reference)}`);
    // The reference is ABS's order id, or ours when their reply never arrived.
    // An unknown order throws, so it is retried instead of being refunded by mistake.
    const payload = await lookup("ident").catch(() => lookup("request_id"));
    return orderResult(payload, reference);
  },
};
