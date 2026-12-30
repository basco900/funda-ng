import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Runs the payment module against an in-memory database and a scripted Bachs.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("/lib/supabase/admin.ts")) {
      return { format: "module", source: "export const createAdminClient = () => globalThis.__admin;", shortCircuit: true };
    }
    if (!url.endsWith(".ts") || !url.includes("/lib/payments/")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const bachs = await import("../../lib/payments/bachs.ts");
const { readBachsAccountState, toCustomerVirtualAccount } = await import("../../lib/payments/virtual-account-state.ts");

const bvn = "12345678901";
const identity = { userId: "user-1", email: "ada@example.com", firstName: "Ada", lastName: "Obi", bvn };
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let tables;
let calls;
let replies;

function adminClient() {
  return {
    from(name) {
      const filters = [];
      let change = null;
      let inserted = null;
      const run = () => {
        if (inserted) {
          tables[name].push(inserted);
          return inserted;
        }
        const row = tables[name].find((item) => filters.every(([key, value]) => item[key] === value)) ?? null;
        if (row && change) Object.assign(row, change);
        return row && structuredClone(row);
      };
      const query = {
        select: () => query,
        eq: (key, value) => (filters.push([key, value]), query),
        update: (values) => ((change = structuredClone(values)), query),
        insert: (values) => ((inserted = { id: "row-1", account_scope: "connected", metadata: {}, account_number: null, bachs_account_id: null, status_reason: null, ...values }), query),
        maybeSingle: async () => ({ data: run(), error: null }),
        single: async () => ({ data: run(), error: null }),
        then: (done) => done({ data: run(), error: null }),
      };
      return query;
    },
  };
}

const row = () => tables.user_virtual_accounts[0];
const called = (method, path) => calls.filter((call) => call.method === method && call.path === path);

beforeEach(() => {
  process.env.BACHS_API_KEY = "sk_sandbox_test";
  delete process.env.BACHS_API_BASE_URL;
  tables = { user_virtual_accounts: [], connected_account_sweeps: [] };
  calls = [];
  replies = {
    "POST /v1/accounts": { id: "acct_1" },
    "GET /v1/accounts/acct_1/persons": { items: [] },
    "POST /v1/accounts/acct_1": { id: "acct_1" },
    "GET /v1/accounts/acct_1": { id: "acct_1", capabilities: { ngn_virtual_accounts: { status: "pending" } }, requirements: { pending_verification: ["persons.per_1.bvn"] } },
    "POST /v1/virtual-accounts": { id: "va_1", account_number: "0123456789", account_name: "Funda - Ada Obi", bank_name: "Nombank" },
  };
  globalThis.__admin = adminClient();
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    const reply = replies[`${init.method} ${path}`];
    if (!reply) throw new Error(`Unexpected request ${init.method} ${path}`);
    return Response.json(reply.fail ?? reply, { status: reply.fail ? (reply.status ?? 400) : 200 });
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = { ...realEnv };
});

test("opens an account with the current Bachs API and sends the customer's own identity", async () => {
  const saved = await bachs.requestUserVirtualAccount(identity);
  const [created] = called("POST", "/v1/accounts");
  assert.equal(created.body.configuration, undefined);
  assert.equal(created.body.contact_email, identity.email);
  assert.deepEqual(Object.keys(created.body.capabilities), ["ngn_virtual_accounts", "payouts", "platform_transfers"]);
  const [sent] = called("POST", "/v1/accounts/acct_1");
  assert.deepEqual(sent.body.fields.persons, [{ first_name: "Ada", last_name: "Obi", bvn, relationship: { representative: true } }]);
  assert.equal(toCustomerVirtualAccount(saved).state, "checking");
});

test("never keeps the BVN in Funda's records or request keys", async () => {
  await bachs.requestUserVirtualAccount(identity);
  assert.ok(!JSON.stringify(tables).includes(bvn));
  assert.ok(!calls.some((call) => JSON.stringify(call.headers).includes(bvn)));
});

test("issues the permanent number as soon as Bachs allows it", async () => {
  replies["GET /v1/accounts/acct_1"] = { id: "acct_1", capabilities: { ngn_virtual_accounts: { status: "active" } } };
  const customer = toCustomerVirtualAccount(await bachs.requestUserVirtualAccount(identity));
  assert.equal(customer.state, "active");
  assert.equal(customer.account_number, "0123456789");
  assert.equal(called("POST", "/v1/virtual-accounts")[0].headers["X-Account-Id"], "acct_1");
});

test("shows Bachs' reason and corrects the same person on a second try", async () => {
  replies["GET /v1/accounts/acct_1"] = {
    id: "acct_1",
    capabilities: { ngn_virtual_accounts: { status: "restricted" } },
    requirements: { currently_due: ["persons.per_1.bvn"], errors: [{ reason: "We couldn't find this BVN." }] },
  };
  const customer = toCustomerVirtualAccount(await bachs.requestUserVirtualAccount(identity));
  assert.deepEqual([customer.state, customer.reason], ["rejected", "We couldn't find this BVN."]);
  replies["GET /v1/accounts/acct_1/persons"] = { items: [{ id: "per_1", relationship: { representative: true } }] };
  await bachs.requestUserVirtualAccount(identity);
  assert.equal(called("POST", "/v1/accounts").length, 1);
  assert.equal(called("POST", "/v1/accounts/acct_1")[1].body.fields.persons[0].id, "per_1");
  await bachs.requestUserVirtualAccount(identity);
  await assert.rejects(bachs.requestUserVirtualAccount(identity), bachs.PaymentCustomerError);
});

test("does not send details again while they are being checked", async () => {
  await bachs.requestUserVirtualAccount(identity);
  await bachs.requestUserVirtualAccount(identity);
  assert.equal(called("POST", "/v1/accounts/acct_1").length, 1);
});

test("a Bachs update turns a checking customer active", async () => {
  await bachs.requestUserVirtualAccount(identity);
  replies["GET /v1/accounts/acct_1"] = { id: "acct_1", capabilities: { ngn_virtual_accounts: { status: "active" } } };
  await bachs.syncConnectedAccount("acct_1");
  assert.equal(row().account_number, "0123456789");
  assert.equal(await bachs.syncConnectedAccount("acct_unknown"), null);
});

test("reading an account never opens one or contacts Bachs without an identity", async () => {
  assert.equal(await bachs.getUserVirtualAccount("user-1"), null);
  tables.user_virtual_accounts.push({ id: "row-1", user_id: "user-1", account_scope: "platform", status: "active", account_number: "9999999999", bachs_account_id: "acct_1", metadata: {} });
  const customer = toCustomerVirtualAccount(await bachs.getUserVirtualAccount("user-1"));
  assert.deepEqual([customer.state, customer.account_number], ["none", null]);
  assert.equal(calls.length, 0);
});

test("a name waiting for review is checking, and an untouched account is none", () => {
  const state = (requirements, status = "restricted") => readBachsAccountState({ id: "a", capabilities: { ngn_virtual_accounts: { status } }, requirements }).state;
  assert.equal(state({ pending_verification: ["persons.per_1.last_name"], errors: [] }), "checking");
  assert.equal(state({ currently_due: ["persons.representative.bvn"] }), "none");
  assert.equal(state({}, "rejected"), "rejected");
});

test("money that has not settled waits, while a refused transfer fails", async () => {
  tables.connected_account_sweeps.push({ id: "s1", charge_id: "ch_1", account_id: "acct_1", amount: "990.00", status: "pending", attempts: 7 });
  replies["POST /v1/transfers"] = { fail: { error_code: "INSUFFICIENT_BALANCE", detail: "Not settled" } };
  assert.equal(await bachs.executeConnectedAccountSweep("ch_1"), "waiting");
  assert.deepEqual([tables.connected_account_sweeps[0].status, tables.connected_account_sweeps[0].attempts], ["pending", 7]);
  replies["POST /v1/transfers"] = { fail: { error_code: "VALIDATION_ERROR", detail: "Bad" } };
  await bachs.executeConnectedAccountSweep("ch_1");
  assert.equal(tables.connected_account_sweeps[0].status, "failed");
});
