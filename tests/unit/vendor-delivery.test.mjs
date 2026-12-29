import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The vendor adapters use extensionless imports and TypeScript-only syntax.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".ts") || !url.includes("/lib/test-engine/")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { maskawasub } = await import("../../lib/test-engine/vendors/maskawasub.ts");

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let requests;
const respond = (payload, status = 200) => {
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return new Response(JSON.stringify(payload), { status });
  };
};
const power = { type: "electricity", amount: 500, phone: "08030000000", reference: "r", disco: "ikedc", meterNumber: "1111111111", meterType: "prepaid" };
const exam = { type: "education", amount: 4000, phone: "08030000000", reference: "r", examBody: "waec", packageCode: "waec-result" };

beforeEach(() => {
  requests = [];
  process.env.MASKAWASUB_API_KEY = "k";
  respond({});
});
afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...realEnv };
});

test("Maskawasub never turns exam or TV orders into data purchases", async () => {
  for (const type of ["education", "tv"]) {
    await assert.rejects(maskawasub.purchase({ ...exam, type }), (error) => error.definitive === true);
  }
  assert.equal(requests.length, 0);
});

test("Maskawasub refuses an electricity company it does not list instead of paying another one", async () => {
  await assert.rejects(maskawasub.purchase({ ...power, disco: "aple" }), (error) => error.definitive === true);
  assert.equal(requests.length, 0);
});

test("no supplier claims a service its adapter cannot deliver", async () => {
  const { vendors } = await import("../../lib/test-engine/vendors/index.ts");
  assert.deepEqual(Object.keys(vendors).sort(), ["absvendor", "maskawasub", "smeplug", "twinsdata"]);
  for (const vendor of Object.values(vendors)) {
    assert.ok(!vendor.services.includes("tv") && !vendor.services.includes("education"));
  }
  assert.ok(!vendors.smeplug.services.includes("electricity"));
});

test("Maskawasub electricity reports what the provider actually said", async () => {
  respond({ Status: "successful", token: "42", id: 7 });
  assert.equal((await maskawasub.purchase(power)).status, "successful");
  respond({ Status: "successful", id: 7 });
  assert.equal((await maskawasub.purchase(power)).status, "pending");
  assert.equal((await maskawasub.purchase({ ...power, meterType: "postpaid" })).status, "successful");
  respond({ Status: "failed", msg: "Invalid meter" });
  await assert.rejects(maskawasub.purchase(power), (error) => error.definitive === true);
  respond({ Status: "successful", token: "42" });
  requests = [];
  assert.equal((await maskawasub.requery("7", "electricity")).token, "42");
  assert.match(requests[0], /\/billpayment\/7\/$/);
});

const { verifyCustomer } = await import("../../lib/test-engine/verify-customer.ts");
const meter = { service: "electricity", provider: "ikedc", number: "1111111111", type: "prepaid" };

test("verification without keys fails and contacts nobody", async () => {
  for (const key of ["ABS_VENDOR_API_KEY", "ABSVENDOR_API_KEY"]) delete process.env[key];
  respond({ status: true, data: { customer_name: "Real Person" } });
  await assert.rejects(verifyCustomer(meter), /can't verify numbers right now/);
  assert.equal(requests.length, 0);
});

test("smartcards and profile codes are refused, never guessed", async () => {
  process.env.ABS_VENDOR_API_KEY = "k";
  respond({ status: true, data: { customer_name: "Real Person" } });
  for (const lookup of [{ service: "tv", provider: "dstv", number: "1" }, { service: "education", provider: "jamb", number: "1" }]) {
    await assert.rejects(verifyCustomer(lookup), /can't verify numbers right now/);
  }
  assert.equal(requests.length, 0);
});

const { createHmac } = await import("node:crypto");
const { absvendor, verifyAbsWebhook } = await import("../../lib/test-engine/vendors/absvendor.ts");
const bundle = { type: "data", network: "mtn", planId: "6BO1H", amount: 290, phone: "08030000000", reference: "ref-1" };

test("ABS Vendor keeps its order id and maps every order state", async () => {
  process.env.ABS_VENDOR_API_KEY = "k";
  for (const [Status, expected] of [["successful", "successful"], ["Processing", "pending"], ["failed", "failed"], ["Refund", "failed"]]) {
    respond({ Status, ident: "BD1" });
    const result = await absvendor.requery("BD1");
    assert.equal(result.status, expected);
    assert.equal(result.providerReference, "BD1");
  }
  respond({ Status: "Processing", ident: "BD2" });
  assert.deepEqual(await absvendor.purchase(bundle).then((r) => [r.status, r.providerReference]), ["pending", "BD2"]);
});

test("ABS Vendor refuses undocumented services and never fails an unknown order", async () => {
  process.env.ABS_VENDOR_API_KEY = "k";
  respond({ Status: "failed", message: "Transaction not found for this account" }, 404);
  await assert.rejects(absvendor.requery("missing"), /not found/);
  assert.equal(requests.length, 2);
  await assert.rejects(absvendor.purchase({ ...bundle, type: "education" }), (error) => error.definitive === true);
  assert.equal(requests.length, 2);
});

test("ABS Vendor webhooks need a fresh, matching signature", () => {
  process.env.ABS_VENDOR_WEBHOOK_SECRET = "secret";
  const now = String(Math.floor(Date.now() / 1000));
  const sign = (body, at = now) => `sha256=${createHmac("sha256", "secret").update(`${at}.${body}`).digest("hex")}`;
  assert.equal(verifyAbsWebhook("{}", now, sign("{}")), true);
  assert.equal(verifyAbsWebhook('{"a":1}', now, sign("{}")), false);
  assert.equal(verifyAbsWebhook("{}", "1000", sign("{}", "1000")), false);
  assert.equal(verifyAbsWebhook("{}", now, null), false);
  delete process.env.ABS_VENDOR_WEBHOOK_SECRET;
  assert.equal(verifyAbsWebhook("{}", now, sign("{}")), false);
});

test("ABS Vendor sells airtime and electricity, and waits for the token", async () => {
  process.env.ABS_VENDOR_API_KEY = "k";
  respond({ Status: "successful", ident: "BA1" });
  assert.equal((await absvendor.purchase({ ...bundle, type: "airtime", mode: "vtu" })).status, "successful");
  assert.match(requests.at(-1), /topup\.php$/);
  const order = { ...power, amount: 1000 };
  assert.equal((await absvendor.purchase(order)).status, "pending");
  assert.match(requests.at(-1), /electricity\.php$/);
  respond({ Status: "successful", ident: "BE1", token: "1234", units: "5" });
  const sold = await absvendor.purchase(order);
  assert.deepEqual([sold.status, sold.token, sold.units], ["successful", "1234", "5"]);
  await assert.rejects(absvendor.purchase({ ...order, amount: 500 }), (error) => error.definitive === true);
  respond({ Status: "successful", processing: true, ident: "BA2" });
  assert.equal((await absvendor.purchase({ ...bundle, type: "airtime", mode: "vtu" })).status, "pending");
});

test("ABS Vendor verifies meters", async () => {
  process.env.ABS_VENDOR_API_KEY = "k";
  respond({ status: true, data: { customer_name: "Real Person" } });
  assert.equal((await verifyCustomer(meter)).name, "REAL PERSON");
  respond({ status: false, text: "Invalid Account number", data: [] }, 400);
  await assert.rejects(verifyCustomer(meter), (error) => error.definitive === true);
  respond({ status: true, data: {} });
  await assert.rejects(verifyCustomer(meter), (error) => error.definitive === false);
});

const { twinsdata } = await import("../../lib/test-engine/vendors/twinsdata.ts");
const { dataAmountMbFromName, parsePlanValidity } = await import("../../lib/test-engine/plan-parser.ts");

test("TwinsData's hand-typed plans get a readable size and duration", async () => {
  process.env.TWINSDATA_API_KEY = "k";
  const plan = (id, name, size, validity, network = "MTN") => ({ id, network, type: "SME", plan_type: "SME", name, size, validity, price: "1,480.00" });
  respond({ success: true, data: { plans: [
    plan(623, "SME 500 mb7days Mtn", "500MB", "7DAYS VALIDITY (500MB)"),
    plan(809, "MTN 1.5 GB 2Days", "1.5", "2Days"),
    plan(595, "Gifting plan", "3.5", "7DAYS VALIDITY"),
    plan(570, "MTN data share", "2GB", "30 to 21days VALIDITY"),
    plan(575, "Glo corporate", "1GB", "30 Days", "GLO"),
  ] } });
  const plans = await twinsdata.getDataPlans("mtn");
  assert.deepEqual(
    plans.map((p) => [p.id, dataAmountMbFromName(p.name), parsePlanValidity(p.name, p.validity).label, p.amount]),
    [["623", 500, "7 Days", 1480], ["809", 1500, "2 Days", 1480], ["595", 3500, "7 Days", 1480], ["570", 2000, "21 Days", 1480]],
  );
});

test("TwinsData only fails an order it clearly refused", async () => {
  process.env.TWINSDATA_API_KEY = "k";
  const order = { ...bundle, planId: "624" };
  respond({ success: true, data: { transaction_id: "T1", status: "success" } });
  assert.deepEqual(await twinsdata.purchase(order).then((r) => [r.status, r.providerReference]), ["successful", "T1"]);
  respond({ success: true, data: { transaction_id: "T1", status: "processing" } });
  assert.equal((await twinsdata.purchase(order)).status, "pending");
  respond({ success: false, message: "Insufficient balance" }, 402);
  await assert.rejects(twinsdata.purchase(order), (error) => error.definitive === true);
  respond({ success: false, message: "Unavailable" }, 503);
  await assert.rejects(twinsdata.purchase(order), (error) => error.definitive === false);
  respond({ success: false, message: "Data purchase could not be completed at the moment. Your wallet has been refunded." }, 502);
  await assert.rejects(twinsdata.purchase(order), (error) => error.definitive === true);
  respond({ success: true });
  assert.equal((await twinsdata.purchase({ ...power, disco: "aple", amount: 1000 })).status, "pending");
  requests = [];
  for (const type of ["education", "tv"]) await assert.rejects(twinsdata.purchase({ ...exam, type }), (error) => error.definitive === true);
  assert.equal(requests.length, 0);
});

test("TwinsData requery finds the order by either reference and never fails an unknown one", async () => {
  process.env.TWINSDATA_API_KEY = "k";
  respond({ success: true, data: { transactions: [{ transaction_id: "T1", ref: "FND-1", status: "failed" }] } });
  assert.equal((await twinsdata.requery("T1")).status, "failed");
  assert.equal((await twinsdata.requery("FND-1")).status, "failed");
  respond({ success: true, data: { transactions: [{ transaction_id: "T3", reference: "FND-3", status: "refunded" }] } });
  assert.equal((await twinsdata.requery("FND-3")).status, "failed");
  await assert.rejects(twinsdata.requery("T2"), (error) => error.definitive === false);
});
