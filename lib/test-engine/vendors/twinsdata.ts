import type { DataPlan, NetworkId, PurchaseInput, PurchaseResult, VtuVendor } from "../types";
import { ProviderRequestError, normalizePhone, providerMessage } from "../utils";

type Json = Record<string, unknown>;

// TwinsData refuses these before placing an order. Anything else (429, 5xx, timeouts) may still have gone through.
const refusedStatuses = new Set([400, 401, 402, 403, 404, 422]);

async function call(path: string, body?: Json, timeoutMs = 30_000): Promise<Json> {
  const base = (process.env.TWINSDATA_BASE_URL || "https://twinsdata.com.ng/api/v1").replace(/\/$/, "");
  const key = process.env.TWINSDATA_API_KEY;
  if (!key) throw new Error("TwinsData API key is not configured.");
  const response = await fetch(`${base}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = providerMessage(payload ?? {}, `TwinsData returned HTTP ${response.status}.`);
    // They answer a failed delivery with a server error, but say when our wallet got the money back.
    throw new ProviderRequestError(message, refusedStatuses.has(response.status) || /has been refunded/i.test(message));
  }
  if (!payload || typeof payload !== "object") throw new ProviderRequestError("TwinsData sent an unreadable reply.");
  return payload;
}

const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});

// Their short names repeat (two AEDC, EEDC and KEDCO), so only the numeric ID is safe to send.
const discoIds: Record<string, number> = {
  ikedc: 1,
  ekedc: 2,
  kedco: 3,
  phed: 4,
  jed: 5,
  ibedc: 6,
  kaedco: 7,
  aedc: 8,
  eedc: 9,
  bedc: 10,
  yedc: 11,
  aple: 12,
};

const minElectricityAmount = 1000;

const sizePattern = /\d+(?:\.\d+)?\s*(?:TB|GB|MB)/i;

/** Their names are typed by hand ("SME 500 mb7days Mtn"), so rebuild them as "500MB SME Mtn (7DAYS VALIDITY)". */
function planName(item: Json): string {
  const rawName = String(item.name ?? "");
  const rawSize = String(item.size ?? "").trim();
  const size = rawSize.match(sizePattern)?.[0] ?? rawName.match(sizePattern)?.[0] ?? (/^\d/.test(rawSize) ? `${rawSize}GB` : rawSize);
  const label = rawName
    .replace(/\d+(?:\.\d+)?\s*(?:TB|GB|MB)/gi, " ")
    .replace(/\d+\s*days?(?:\s*validity)?/gi, " ")
    .replace(/[^\w/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const type = String(item.type ?? item.plan_type ?? "");
  const typed = /sme|corporate|gifting|awoof|coupon|data\s*share/i.test(label) ? label : `${label} ${type}`.trim();
  return `${size.replace(/\s+/g, "").toUpperCase()} ${typed} (${String(item.validity ?? "").trim()})`;
}

function orderResult(payload: Json, reference: string): PurchaseResult {
  const data = record(payload.data);
  const state = String(data.status ?? payload.status ?? "").toLowerCase();
  const status: PurchaseResult["status"] = /^(success|successful|completed|delivered)$/.test(state)
    ? "successful"
    : /^(failed|refunded|reversed|cancelled)$/.test(state)
      ? "failed"
      : !state && payload.success === true
        ? "successful"
        : "pending";
  const orderId = data.transaction_id ?? payload.transaction_id;
  const token = payload.token ?? data.token;
  const units = payload.units ?? data.units;
  return {
    status,
    reference,
    providerReference: orderId ? String(orderId) : undefined,
    message: providerMessage(payload, `TwinsData order ${status}.`),
    token: token ? String(token) : undefined,
    units: units ? String(units) : undefined,
    raw: payload,
  };
}

function orderRequest(input: PurchaseInput): { path: string; order: Json } {
  if (input.type === "data" && input.network && input.planId) {
    return {
      path: "/data/buy.php",
      order: { phone: normalizePhone(input.phone), network: input.network, plan_id: Number(input.planId) },
    };
  }
  if (input.type === "airtime" && input.mode !== "epin" && input.network) {
    return {
      path: "/airtime/buy.php",
      order: { phone: normalizePhone(input.phone), network: input.network, amount: input.amount },
    };
  }
  const disco = input.type === "electricity" && discoIds[input.disco ?? ""];
  if (disco) {
    if (input.amount < minElectricityAmount) {
      throw new ProviderRequestError("The minimum electricity purchase is ₦1,000 right now.", true);
    }
    return {
      path: "/electricity/buy.php",
      order: { disco_id: disco, meter_no: input.meterNumber, meter_type: input.meterType ?? "prepaid", amount: input.amount },
    };
  }
  // Their docs show no PIN format for exams or recharge cards, and no smartcard lookup for TV.
  throw new ProviderRequestError("This service is temporarily unavailable.", true);
}

export const twinsdata: VtuVendor = {
  id: "twinsdata",
  services: ["data", "airtime", "electricity"],
  isConfigured: () => Boolean(process.env.TWINSDATA_API_KEY),

  async getDataPlans(network: NetworkId): Promise<DataPlan[]> {
    const payload = await call(`/data/plans.php?network=${network}`);
    const list = record(payload.data).plans;
    if (!Array.isArray(list)) throw new ProviderRequestError(providerMessage(payload, "TwinsData sent no plan list."));
    return (list as Json[])
      .filter((item) => item.id && String(item.network).toLowerCase() === network)
      .map((item) => ({
        id: String(item.id),
        name: planName(item),
        amount: Number(Number(String(item.price ?? "").replace(/[^\d.]/g, "")).toFixed(2)),
        network,
        vendor: "twinsdata" as const,
        validity: String(item.validity ?? "").trim() || null,
        // They label nearly every plan "SME", so one refused plan says nothing about the rest: drop the type.
        raw: { ...item, plan_type: undefined },
      }))
      .filter((plan) => plan.amount > 0);
  },

  async purchase(input: PurchaseInput): Promise<PurchaseResult> {
    const { path, order } = orderRequest(input);
    const result = orderResult(await call(path, { ...order, ref: input.reference }, 90_000), input.reference);
    if (result.status === "failed") throw new ProviderRequestError(result.message, true);
    // A prepaid meter is only served once its token exists.
    if (input.type === "electricity" && input.meterType !== "postpaid" && !result.token) result.status = "pending";
    return result;
  },

  async getAccount() {
    const payload = await call("/wallet/balance");
    return { balance: Number(payload.balance ?? record(payload.data).balance) };
  },

  async requery(reference: string): Promise<PurchaseResult> {
    const payload = await call("/transactions/index.php");
    const data = payload.data;
    const list = Array.isArray(data) ? data : (record(data).transactions ?? payload.transactions);
    const order = (Array.isArray(list) ? (list as Json[]) : []).find((item) =>
      ["transaction_id", "ref", "reference", "request_id"].some((field) => String(item[field] ?? "") === reference),
    );
    // An unknown order throws, so it is retried instead of being refunded by mistake.
    if (!order) throw new ProviderRequestError("TwinsData has not listed this order yet.");
    return orderResult({ data: order, message: order.message }, reference);
  },
};
