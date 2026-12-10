import { describe, expect, test } from "vitest";
import { CALL_TICKS, compileValidator, Sandbox } from "./lib/sandbox";

/** Compiles `source` (it must compile) and runs it once with `value`. */
async function runOnce(source: string, value: unknown = "x", context: unknown = {}) {
  const compiled = compileValidator(source);
  if (!compiled.ok) throw new Error(compiled.error);
  const sandbox = await Sandbox.create();
  try {
    return sandbox.run(compiled.code, { value, context });
  } finally {
    sandbox.dispose();
  }
}

describe("compileValidator", () => {
  test("strips TypeScript", async () => {
    const outcome = await runOnce(
      `interface Ctx { field: { apiId: string } }
       export default function validate(value: string, ctx: Ctx): true | string {
         return value.length > 3 ? true : \`\${ctx.field.apiId} is too short\`;
       }`,
      "ab",
      { field: { apiId: "title" } },
    );
    expect(outcome).toEqual({ ok: true, result: "title is too short" });
  });

  test("reports a syntax error", () => {
    const compiled = compileValidator("export function validate( {");
    expect(compiled.ok).toBe(false);
  });
});

describe("Sandbox", () => {
  test("finds validate as a named export, a default export or a plain function", async () => {
    for (const source of [
      "export function validate(v) { return v === 1 }",
      "export default (v) => v === 1",
      "function validate(v) { return v === 1 }",
    ]) {
      expect(await runOnce(source, 1)).toEqual({ ok: true, result: true });
    }
  });

  test("passes, fails and returns issue lists", async () => {
    expect(await runOnce("export const validate = () => true")).toEqual({
      ok: true,
      result: true,
    });
    expect(await runOnce("export const validate = () => 'nope'")).toEqual({
      ok: true,
      result: "nope",
    });
    expect(
      await runOnce("export const validate = () => [{ path: '[0]', message: 'bad' }]"),
    ).toEqual({ ok: true, result: [{ path: "[0]", message: "bad" }] });
  });

  test("reports a thrown error", async () => {
    const outcome = await runOnce("export function validate() { throw new RangeError('boom') }");
    expect(outcome).toEqual({ ok: false, failure: "error", message: "RangeError: boom" });
  });

  test("needs a validate function", async () => {
    const outcome = await runOnce("export const check = () => true");
    expect(outcome).toMatchObject({ ok: false, failure: "load" });
  });

  test("stops an endless loop", async () => {
    const outcome = await runOnce("export function validate() { for (;;) {} }");
    expect(outcome).toEqual({
      ok: false,
      failure: "timeout",
      message: "InternalError: interrupted",
    });
  });

  test("stops a loop at load time too", async () => {
    const outcome = await runOnce("while (true) {}\nexport const validate = () => true");
    expect(outcome).toMatchObject({ ok: false, failure: "timeout" });
  });

  test("stops runaway memory", async () => {
    const outcome = await runOnce(`export function validate() {
      const chunks = [];
      for (;;) chunks.push("x".repeat(1 << 20) + chunks.length);
    }`);
    expect(outcome).toMatchObject({ ok: false, failure: "memory" });
  });

  test("stops runaway recursion", async () => {
    const outcome = await runOnce("export function validate() { const f = () => f(); f(); }");
    expect(outcome).toMatchObject({ ok: false, failure: "memory" });
  });

  test("rejects async validators", async () => {
    const outcome = await runOnce("export async function validate() { return true }");
    expect(outcome).toMatchObject({ ok: false, failure: "error" });
  });

  test("has no host APIs", async () => {
    const outcome = await runOnce(`export function validate() {
      return {
        fetch: typeof fetch,
        require: typeof require,
        process: typeof process,
        Convex: typeof Convex,
        setTimeout: typeof setTimeout,
        WebAssembly: typeof WebAssembly,
        viaFunction: (() => { try { return typeof Function("return fetch")() } catch (e) { return String(e) } })(),
        viaConstructor: (() => { try { return typeof (0).constructor.constructor("return process")() } catch (e) { return String(e) } })(),
        globals: Object.getOwnPropertyNames(globalThis).filter((name) => !/^[A-Z]/.test(name)).sort(),
      };
    }`);
    expect(outcome.ok).toBe(true);
    const result = outcome.ok ? (outcome.result as Record<string, unknown>) : {};
    expect(result).toMatchObject({
      fetch: "undefined",
      require: "undefined",
      process: "undefined",
      Convex: "undefined",
      setTimeout: "undefined",
      WebAssembly: "undefined",
      viaFunction: "ReferenceError: fetch is not defined",
      viaConstructor: "ReferenceError: process is not defined",
    });
    // The ECMAScript built-ins (QuickJS-ng adds `performance` and `queueMicrotask`; its clock is
    // the host's, frozen in a Convex transaction), what the prelude defines, and `validate`.
    expect(result.globals).toEqual([
      "decodeURI",
      "decodeURIComponent",
      "encodeURI",
      "encodeURIComponent",
      "escape",
      "eval",
      "exports",
      "globalThis",
      "isFinite",
      "isNaN",
      "module",
      "parseFloat",
      "parseInt",
      "performance",
      "queueMicrotask",
      "undefined",
      "unescape",
      "validate",
    ]);
  });

  test("leaks nothing between calls, or into the host", async () => {
    const leaky = compileValidator(`export function validate() {
      const seen = typeof globalThis.counter;
      globalThis.counter = 1;
      Object.prototype.polluted = true;
      Array.prototype.push = () => 0;
      JSON.stringify = () => "\\"hijacked\\"";
      return seen;
    }`);
    if (!leaky.ok) throw new Error(leaky.error);
    const sandbox = await Sandbox.create();
    try {
      const input = { value: null, context: {} };
      // JSON.stringify was captured before the validator ran, so it can't fake its own verdict.
      expect(sandbox.run(leaky.code, input)).toEqual({ ok: true, result: "undefined" });
      expect(sandbox.run(leaky.code, input)).toEqual({ ok: true, result: "undefined" });
    } finally {
      sandbox.dispose();
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect([1].push(2)).toBe(2);
  });

  test("bounds a whole write's work, not just one call", async () => {
    const busy = compileValidator(`export function validate() {
      let n = 0;
      for (let i = 0; i < 1e6; i++) n += i;
      return true;
    }`);
    if (!busy.ok) throw new Error(busy.error);
    const sandbox = await Sandbox.create();
    try {
      const outcomes = Array.from({ length: 100 }, () =>
        sandbox.run(busy.code, { value: null, context: {} }),
      );
      expect(outcomes[0]).toEqual({ ok: true, result: true });
      expect(outcomes.at(-1)).toMatchObject({ ok: false, failure: "timeout" });
      expect(sandbox.exhausted).toBe(true);
    } finally {
      sandbox.dispose();
    }
  });

  test("timing: cold start, warm runs and the CPU budget", async () => {
    const started = performance.now();
    const sandbox = await Sandbox.create();
    const cold = performance.now() - started;
    const simple = compileValidator("export const validate = (v) => typeof v === 'string'");
    const loop = compileValidator("export function validate() { for (;;) {} }");
    if (!simple.ok || !loop.ok) throw new Error("compile failed");
    try {
      const warmStart = performance.now();
      for (let i = 0; i < 100; i++) sandbox.run(simple.code, { value: "x", context: {} });
      const warm = (performance.now() - warmStart) / 100;
      const loopStart = performance.now();
      sandbox.run(loop.code, { value: null, context: {} });
      const budget = performance.now() - loopStart;
      console.info(
        `sandbox: cold start ${cold.toFixed(1)} ms, one simple run ${warm.toFixed(2)} ms, ` +
          `${CALL_TICKS} ticks (an endless loop's budget) ${budget.toFixed(1)} ms`,
      );
      expect(warm).toBeLessThan(20);
      expect(budget).toBeLessThan(500);
    } finally {
      sandbox.dispose();
    }
  });
});
