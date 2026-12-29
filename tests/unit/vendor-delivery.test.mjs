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

const { vtpass } = await import("../../lib/test-engine/vendors/vtpass.ts");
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
const keys = { VTPASS_API_KEY: "k", VTPASS_PUBLIC_KEY: "p", VTPASS_SECRET_KEY: "s" };
const power = { type: "electricity", amount: 500, phone: "08030000000", reference: "r", disco: "ikedc", meterNumber: "1111111111", meterType: "prepaid" };
const exam = { type: "education", amount: 4000, phone: "08030000000", reference: "r", examBody: "waec", packageCode: "waec-result" };
const delivered = { code: "000", content: { transactions: { status: "delivered", transactionId: "t" } } };

beforeEach(() => {
  requests = [];
  for (const key of Object.keys(keys)) delete process.env[key];
  process.env.VTPASS_ENV = "sandbox";
  process.env.MASKAWASUB_API_KEY = "k";
  respond({});
});
afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...realEnv };
});

for (const input of [power, exam, { ...power, type: "tv" }, { ...power, type: "airtime" }]) {
  test(`VTpass without keys rejects ${input.type} definitively and sends nothing`, async () => {
    assert.equal(vtpass.isConfigured(), false);
    await assert.rejects(vtpass.purchase(input), (error) => error.definitive === true);
    assert.equal(requests.length, 0);
  });
}

test("VTpass sandbox is never sellable in production", () => {
  Object.assign(process.env, keys, { NODE_ENV: "production" });
  assert.equal(vtpass.isConfigured(), false);
  process.env.VTPASS_ENV = "live";
  assert.equal(vtpass.isConfigured(), true);
});

test("VTpass stays pending when a paid order has no token or PIN", async () => {
  Object.assign(process.env, keys);
  respond(delivered);
  for (const input of [power, exam]) {
    const result = await vtpass.purchase(input);
    assert.equal(result.status, "pending");
    assert.equal(result.token, undefined);
    assert.equal(result.units, undefined);
    assert.equal(result.providerReference, result.reference);
  }
  assert.equal((await vtpass.purchase({ ...power, meterType: "postpaid" })).status, "successful");
});

test("VTpass passes through real tokens and PINs", async () => {
  Object.assign(process.env, keys);
  respond({ ...delivered, token: "1234-5678", units: "7.1" });
  const electricity = await vtpass.purchase(power);
  assert.deepEqual([electricity.status, electricity.token, electricity.units], ["successful", "1234-5678", "7.1"]);
  assert.equal((await vtpass.requery("r", "electricity")).token, "1234-5678");
  respond({ ...delivered, cards: [{ Serial: "S1", Pin: "999" }] });
  const pins = await vtpass.purchase(exam);
  assert.deepEqual([pins.status, pins.educationPins[0].pin, pins.educationPins[0].serial], ["successful", "999", "S1"]);
});

test("VTpass network and provider errors never become a sale", async () => {
  Object.assign(process.env, keys);
  respond({ response_description: "down" }, 500);
  await assert.rejects(vtpass.purchase(power), (error) => !error.definitive);
  respond({ code: "016", content: { transactions: { status: "failed" } } });
  assert.equal((await vtpass.purchase(power)).status, "failed");
});

test("Maskawasub never turns exam or TV orders into data purchases", async () => {
  for (const type of ["education", "tv"]) {
    await assert.rejects(maskawasub.purchase({ ...exam, type }), (error) => error.definitive === true);
  }
  assert.equal(requests.length, 0);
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

test("verification without keys fails and never calls VTpass", async () => {
  for (const key of [...Object.keys(keys), "ABS_VENDOR_API_KEY", "ABSVENDOR_API_KEY"]) delete process.env[key];
  respond({ code: "000", content: { Customer_Name: "Real Person" } });
  await assert.rejects(verifyCustomer(meter), /can't verify numbers right now/);
  assert.equal(requests.length, 0);
});

test("verification returns only what VTpass returned", async () => {
  Object.assign(process.env, keys, { VTPASS_ENV: "live" });
  respond({ code: "000", content: { Customer_Name: "Real Person" } });
  const customer = await verifyCustomer(meter);
  assert.equal(customer.name, "REAL PERSON");
  assert.equal(customer.address, undefined);
  assert.equal(customer.currentBouquet, undefined);
});

test("an unknown number or a nameless reply is rejected", async () => {
  Object.assign(process.env, keys, { VTPASS_ENV: "live" });
  for (const content of [{ error: "Invalid meter" }, { Customer_Name: "X", WrongBillersCode: true }, {}]) {
    respond({ code: "000", content });
    await assert.rejects(verifyCustomer(meter), (error) => error.definitive === true);
  }
  respond({}, 500);
  await assert.rejects(verifyCustomer(meter), (error) => error.definitive === false);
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

test("ABS Vendor verifies meters when VTpass is not set up", async () => {
  for (const key of Object.keys(keys)) delete process.env[key];
  process.env.ABS_VENDOR_API_KEY = "k";
  respond({ status: true, data: { customer_name: "Real Person" } });
  assert.equal((await verifyCustomer(meter)).name, "REAL PERSON");
  respond({ status: false, text: "Invalid Account number", data: [] }, 400);
  await assert.rejects(verifyCustomer(meter), (error) => error.definitive === true);
  respond({ status: true, data: {} });
  await assert.rejects(verifyCustomer(meter), (error) => error.definitive === false);
});
