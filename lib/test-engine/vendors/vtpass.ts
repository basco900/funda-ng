import type { CustomerLookup, DataPlan, EducationPinItem, NetworkId, PurchaseResult, VerifiedCustomer, VtuVendor } from "../types";
import { ProviderRequestError, safeError, vtpassReference } from "../utils";

const dataServices: Record<NetworkId, string> = {
  mtn: "mtn-data",
  airtel: "airtel-data",
  glo: "glo-data",
  "9mobile": "etisalat-data",
};

const airtimeServices: Record<NetworkId, string> = {
  mtn: "mtn",
  airtel: "airtel",
  glo: "glo",
  "9mobile": "etisalat",
};

const electricityServices: Record<string, string> = {
  ikedc: "ikeja-electric",
  ekedc: "eko-electric",
  aedc: "abuja-electric",
  ibedc: "ibadan-electric",
  kedco: "kano-electric",
  jed: "jos-electric",
  eedc: "enugu-electric",
  phed: "portharcourt-electric",
  kaedco: "kaduna-electric",
  yedc: "yola-electric",
  bedc: "benin-electric",
  aple: "aba-electric",
};

const tvServices: Record<string, string> = {
  dstv: "dstv",
  gotv: "gotv",
  startimes: "startimes",
  showmax: "showmax",
};

const educationServices: Record<string, string> = {
  waec: "waec",
  "waec-result": "waec",
  "waec-registration": "waec-registration",
  neco: "neco",
  "neco-result": "neco",
  "neco-bece": "neco",
  "neco-registration": "neco-registration",
  jamb: "jamb",
  "jamb-utme": "jamb",
  "jamb-utme-mock": "jamb",
  "jamb-de": "jamb",
  nabteb: "nabteb",
  "nabteb-result": "nabteb",
  "nabteb-registration": "nabteb",
  nbais: "nbais",
  "nbais-result": "nbais",
};

function baseUrl() {
  return process.env.VTPASS_ENV === "live" ? "https://vtpass.com/api" : "https://sandbox.vtpass.com/api";
}

function headers(method: "GET" | "POST") {
  const apiKey = process.env.VTPASS_API_KEY;
  const publicKey = process.env.VTPASS_PUBLIC_KEY;
  const secretKey = process.env.VTPASS_SECRET_KEY;
  if (!apiKey || !publicKey || !secretKey) throw new ProviderRequestError("This service is temporarily unavailable.", true);
  return {
    "Content-Type": "application/json",
    "api-key": apiKey,
    ...(method === "GET" ? { "public-key": publicKey } : { "secret-key": secretKey }),
  };
}

// VTpass responses contain provider-specific nested fields not covered by a published schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStatus(payload: Record<string, any>): PurchaseResult["status"] {
  const inner = String(payload?.content?.transactions?.status ?? "").toLowerCase();
  if (["delivered", "successful", "success"].includes(inner)) return "successful";
  if (["failed", "reversed"].includes(inner)) return "failed";
  if (payload.code === "000" && !inner) return "successful";
  return "pending";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function deliveredToken(payload: Record<string, any>): string | undefined {
  const token = payload?.token || payload?.Token || payload?.mainToken || payload?.purchased_code || payload?.cards?.[0]?.Pin;
  return token ? String(token) : undefined;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function deliveredPins(payload: Record<string, any>, examBody: string, serviceName: string): EducationPinItem[] {
  const cards = payload?.cards || payload?.tokens;
  if (Array.isArray(cards) && cards.length > 0) {
    return cards
      .map((card: Record<string, string | number>) => ({
        pin: String(card.Pin || card.pin || card.token || card.Token || ""),
        serial: card.Serial || card.serial ? String(card.Serial || card.serial) : undefined,
        examBody,
        serviceName,
        instructions: card.instructions ? String(card.instructions) : undefined,
      }))
      .filter((card) => card.pin);
  }
  const token = deliveredToken(payload);
  const serial = payload?.Serial || payload?.serial;
  return token ? [{ pin: token, serial: serial ? String(serial) : undefined, examBody, serviceName }] : [];
}

const verifiableServices = { electricity: electricityServices, tv: tvServices, education: educationServices };

/** Looks up who a meter, smartcard or profile code belongs to. Throws unless VTpass returns a real name. */
export async function verifyVtpassCustomer(input: CustomerLookup): Promise<VerifiedCustomer> {
  const serviceID = verifiableServices[input.service][input.provider];
  const unavailable = () => new ProviderRequestError("We can't verify numbers right now. Please try again later.");
  if (!serviceID || !vtpass.isConfigured()) throw unavailable();

  // Provider-specific nested fields, as above.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let payload: Record<string, any>;
  try {
    const response = await fetch(`${baseUrl()}/merchant-verify`, {
      method: "POST",
      headers: headers("POST"),
      body: JSON.stringify({ billersCode: input.number, serviceID, ...(input.type ? { type: input.type } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    payload = await response.json();
    if (!response.ok) throw new Error(`VTpass verification returned ${response.status}`);
  } catch (error) {
    console.warn("VTpass verification failed:", error instanceof Error ? error.message : error);
    throw unavailable();
  }

  const content = payload?.content;
  const name = String(content?.Customer_Name || content?.customer_name || content?.name || "").trim();
  if (payload?.code !== "000" || content?.error || content?.WrongBillersCode === true || !name) {
    throw new ProviderRequestError("We couldn't verify this number. Check it and try again.", true);
  }

  const text = (value: unknown) => (value ? String(value).trim() || undefined : undefined);
  const amount = (value: unknown) => (value && Number.isFinite(Number(value)) ? Number(value) : undefined);
  return {
    name: name.toUpperCase(),
    address: text(content.Address || content.address),
    arrears: amount(content.Customer_Arrears),
    customerNumber: text(content.Customer_Number),
    currentBouquet: text(content.Current_Bouquet || content.current_bouquet),
    renewalAmount: amount(content.Renewal_Amount),
    dueDate: text(content.Due_Date || content.due_date),
  };
}

export const vtpass: VtuVendor = {
  id: "vtpass",
  isConfigured: () => {
    // Sandbox purchases deliver nothing, so they must never be sold to real customers.
    if (process.env.NODE_ENV === "production" && process.env.VTPASS_ENV !== "live") return false;
    return Boolean(process.env.VTPASS_API_KEY && process.env.VTPASS_SECRET_KEY && process.env.VTPASS_PUBLIC_KEY);
  },

  async getDataPlans(network) {
    try {
      const response = await fetch(`${baseUrl()}/service-variations?serviceID=${dataServices[network]}`, {
        headers: headers("GET"),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.response_description || "VTpass could not load plans.");
      const variations = payload?.content?.variations ?? payload?.content?.varations ?? [];
      return variations.map((plan: Record<string, string>): DataPlan => ({
        id: plan.variation_code,
        name: plan.name,
        amount: Number(plan.variation_amount),
        network,
        vendor: "vtpass",
      }));
    } catch (error) {
      throw new Error(safeError(error));
    }
  },

  async purchase(input) {
    if (input.type === "airtime" && input.mode === "epin") throw new Error("VTpass recharge-card generation is not implemented. A top-up cannot fulfil a card order.");
    const requestId = vtpassReference(input.reference);
    const body: Record<string, string | number> = {
      request_id: requestId,
      phone: input.phone || "08012345678",
      amount: input.amount,
    };

    if (input.type === "electricity") {
      const discoKey = (input.disco || "ikedc").toLowerCase();
      body.serviceID = electricityServices[discoKey] || "ikeja-electric";
      body.billersCode = input.meterNumber || input.phone;
      body.variation_code = input.meterType || "prepaid";
    } else if (input.type === "tv") {
      const opKey = (input.operator || "dstv").toLowerCase();
      body.serviceID = tvServices[opKey] || opKey;
      body.billersCode = input.smartcardNumber || input.phone;
      body.variation_code = input.packageCode || "";
      body.subscription_type = input.subscriptionType || "change";
    } else if (input.type === "education") {
      const examKey = (input.examBody || "waec").toLowerCase();
      const pkgCode = (input.packageCode || "waec-result").toLowerCase();
      body.serviceID = educationServices[pkgCode] || educationServices[examKey] || examKey;
      body.billersCode = input.profileCode || input.phone;
      body.variation_code = pkgCode;
      if (input.quantity && input.quantity > 1) {
        body.quantity = input.quantity;
      }
    } else if (input.type === "data") {
      body.serviceID = input.network ? dataServices[input.network] : "mtn-data";
      body.billersCode = input.phone;
      body.variation_code = input.planId ?? "";
    } else {
      body.serviceID = input.network ? airtimeServices[input.network] : "mtn";
    }

    const response = await fetch(`${baseUrl()}/pay`, {
      method: "POST",
      headers: headers("POST"),
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.response_description || "VTpass purchase request failed.");

    const token = deliveredToken(payload);
    const educationPins = input.type === "education"
      ? deliveredPins(payload, input.examBody || "waec", input.packageCode || "Exam PIN")
      : undefined;
    const undelivered =
      (input.type === "electricity" && input.meterType !== "postpaid" && !token) ||
      (input.type === "education" && !educationPins?.length);
    const status = mapStatus(payload);
    const units = payload?.units || payload?.Units;

    return {
      // Paid but no token or PIN yet: keep it pending so it is followed up, never invent one.
      status: status === "successful" && undelivered ? "pending" : status,
      reference: requestId,
      // Requery only accepts the request ID, so that is the reference worth storing.
      providerReference: requestId,
      message: payload?.response_description || "VTpass accepted the request.",
      token,
      units: units ? String(units) : undefined,
      educationPins,
      raw: payload,
    };
  },

  async requery(reference, type) {
    const response = await fetch(`${baseUrl()}/requery`, {
      method: "POST",
      headers: headers("POST"),
      body: JSON.stringify({ request_id: reference }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.response_description || "VTpass requery failed.");
    return {
      status: mapStatus(payload),
      reference,
      providerReference: reference,
      message: payload?.response_description || "Transaction status received.",
      token: deliveredToken(payload),
      units: payload?.units || payload?.Units ? String(payload.units || payload.Units) : undefined,
      educationPins: type === "education" ? deliveredPins(payload, "", "Exam PIN") : undefined,
      raw: payload,
    };
  },
};
