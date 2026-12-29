import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../../lib/test-engine/plan-parser.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { parsePlanValidity } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

test("durations are read however the supplier brackets them", () => {
  for (const [name, label] of [
    ["2.0GB CORPORATE GIFTING 2 (30[days] CORPORATE 2)", "30 Days"],
    ["300.0MB CORPORATE GIFTING (2[days] CORPORATE)", "2 Days"],
    ["1.0GB CORPORATE GIFTING ([7days] CORPORATE)", "7 Days"],
    ["1.0GB SME2 (7 days)", "7 Days"],
    ["1GB Share - Weekly", "7 Days"],
    ["1GB DATA AWOOF (1 day)", "1 Day"],
  ]) assert.equal(parsePlanValidity(name).label, label, name);
});
