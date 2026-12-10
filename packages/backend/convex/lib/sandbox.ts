import { QuickJSFFI } from "@jitl/quickjs-ng-wasmfile-release-sync/ffi";
import { transform } from "sucrase";
// The engine's Emscripten loader and its WebAssembly, by path: the Workers build (no
// `import.meta`, no Node APIs), and a path ending in .wasm, which Convex's bundler (and
// vite-plugin-wasm-module in tests) compiles into a WebAssembly.Module.
// @ts-expect-error The Workers build ships no types of its own (it's the package's
// `emscripten-module` export under the `workerd` condition); `QUICKJS_NG` types it.
import loadEmscriptenModule from "../../node_modules/@jitl/quickjs-ng-wasmfile-release-sync/dist/emscripten-module.cloudflare.cjs";
import quickJsWasm from "../../node_modules/@jitl/quickjs-ng-wasmfile-release-sync/dist/emscripten-module.wasm";
// The engine's CommonJS build, by path: the ESM build `import()`s a chunk of itself, which
// Convex can't load while it evaluates the schema (the schema's imports reach this module).
import {
  newVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSSyncVariant,
  QuickJSWASMModule,
} from "../../node_modules/quickjs-emscripten-core/dist/index.js";

/**
 * The sandbox custom validators run in (FS-07, docs/CUSTOM-VALIDATORS.md): QuickJS compiled to
 * WebAssembly, a separate JavaScript engine inside the Convex runtime. Convex disallows `eval`
 * and `new Function`, and running user code in the deployment's own V8 would hand it `ctx`,
 * `fetch` and the module's globals; QuickJS has none of them. A validator sees only the
 * ECMAScript built-ins and the JSON it's given, and gives back JSON.
 *
 * It runs inside queries and mutations (Convex supports WebAssembly there, the same way Convex
 * Auth hashes passwords), so validation stays in the write's transaction.
 *
 * Limits, per run of one write's validators:
 * - memory: each sandbox is its own instance of the WebAssembly module, on a linear memory that
 *   can't grow past `MEMORY_LIMIT_BYTES` (QuickJS's own heap limit doesn't hold in its WASM
 *   build, which can't measure allocations), and `MAX_STACK_BYTES` of stack;
 * - CPU: counted in QuickJS interrupt checks (about every 10,000 bytecode branches and calls)
 *   rather than wall time, because time stands still inside a Convex query or mutation. The
 *   same validator gets the same verdict on every run, whatever the server's load.
 */

/**
 * The engine (QuickJS-ng), loaded statically: a Convex query or mutation can't `import()`, which
 * the package's own variant and `newQuickJSWASMModuleFromVariant` do.
 */
const QUICKJS_NG: QuickJSSyncVariant = {
  type: "sync",
  importFFI: async () => QuickJSFFI,
  importModuleLoader: async () => loadEmscriptenModule,
};

/** WebAssembly pages are 64 KiB; the module declares 256 of them (16 MiB) as its minimum. */
const PAGE_BYTES = 64 * 1024;
const MIN_PAGES = 256;
/** One sandbox's whole memory: the engine itself, then about 16 MiB for what validators make. */
export const MEMORY_LIMIT_BYTES = 24 * 1024 * 1024;
/** Deep enough for ordinary recursion; a runaway one stops with "stack overflow". */
export const MAX_STACK_BYTES = 128 * 1024;
/**
 * Interrupt checks one call may take: about 10 million loop iterations, some 40 ms of work in
 * Node (sandbox.test.ts measures it).
 */
export const CALL_TICKS = 1000;
/** Interrupt checks a whole sandbox may take: one write's validators together (about 200 ms). */
export const TOTAL_TICKS = 5000;
/** The largest result a validator may return, as JSON. */
const MAX_RESULT_CHARS = 64 * 1024;
/** The largest validator source. */
export const MAX_SOURCE_CHARS = 64 * 1024;

/** What `compileValidator` gives: the JavaScript the sandbox runs, or why the source is wrong. */
export type CompileResult = { ok: true; code: string } | { ok: false; error: string };

/**
 * TypeScript (or JavaScript) source → the script the sandbox evaluates. Types are stripped and
 * `export` becomes assignments to `module.exports`; the source must export (or declare) a
 * function `validate`. Imports compile but fail when loaded: the sandbox has no modules.
 */
export function compileValidator(source: string): CompileResult {
  if (source.length > MAX_SOURCE_CHARS) {
    return { ok: false, error: `Keep the source under ${MAX_SOURCE_CHARS / 1024} KB` };
  }
  try {
    const { code } = transform(source, {
      transforms: ["typescript", "imports"],
      disableESTransforms: true,
    });
    return { ok: true, code };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Runs before the validator's code: CommonJS-style `module`/`exports` for the compiled code. */
const PRELUDE = "var module = { exports: {} }; var exports = module.exports;\n";

/**
 * Runs after it: finds `validate` and defines the entry point the host calls. The input and the
 * result cross the boundary as JSON strings, so nothing but data ever leaves the sandbox.
 */
const EPILOGUE = `
;(function () {
  var exported = module.exports;
  var validate =
    typeof exported === "function" ? exported
    : exported && typeof exported.default === "function" ? exported.default
    : exported && typeof exported.validate === "function" ? exported.validate
    : typeof globalThis.validate === "function" ? globalThis.validate
    : undefined;
  if (!validate) throw new TypeError("The validator must export a function named validate");
  var parse = JSON.parse;
  var stringify = JSON.stringify;
  return function (input) {
    var args = parse(input);
    var result = validate(args.value, args.context);
    if (result !== null && typeof result === "object" && typeof result.then === "function") {
      throw new TypeError("validate must return its verdict directly; it can't be async");
    }
    var json = stringify(result === undefined ? null : result);
    return json === undefined ? "null" : json;
  };
})()
`;

/** Why a run produced no verdict. */
export type SandboxFailure =
  /** The source doesn't load: a syntax error, no `validate`, an import. */
  | "load"
  /** `validate` threw. */
  | "error"
  /** It ran out of its CPU budget (an endless loop, or just too much work). */
  | "timeout"
  /** It ran out of memory or stack. */
  | "memory"
  /** It returned something that isn't JSON, or too much of it. */
  | "result";

export type SandboxOutcome =
  | { ok: true; result: unknown }
  | { ok: false; failure: SandboxFailure; message: string };

/** The engine's own error, as `name: message`. */
function errorMessage(context: QuickJSContext, handle: QuickJSHandle): string {
  const dumped: unknown = context.dump(handle);
  if (typeof dumped === "object" && dumped !== null && "message" in dumped) {
    const name = "name" in dumped && typeof dumped.name === "string" ? dumped.name : "Error";
    return `${name}: ${String(dumped.message)}`;
  }
  return String(dumped);
}

function classify(message: string, fallback: SandboxFailure): SandboxFailure {
  if (message === "InternalError: interrupted") return "timeout";
  if (
    message.includes("out of memory") ||
    message.includes("stack overflow") ||
    message.includes("Maximum call stack size exceeded")
  ) {
    return "memory";
  }
  return fallback;
}

/**
 * One write's sandbox: a QuickJS runtime with the limits above. Each call gets a fresh context,
 * so nothing one validator (or one call) leaves on its global is seen by the next. Dispose it
 * when done.
 */
export class Sandbox {
  readonly #runtime: QuickJSRuntime;
  #ticks = 0;
  #callTicks = 0;
  #exhausted = false;

  private constructor(runtime: QuickJSRuntime) {
    this.#runtime = runtime;
    runtime.setMaxStackSize(MAX_STACK_BYTES);
    runtime.setInterruptHandler(() => {
      this.#ticks += 1;
      this.#callTicks += 1;
      if (this.#ticks > TOTAL_TICKS) this.#exhausted = true;
      return this.#exhausted || this.#callTicks > CALL_TICKS;
    });
  }

  /**
   * A new instance of the (already compiled) module on fresh memory, about a millisecond: no
   * state, and no damage from a run that hit a limit, carries over to the next sandbox.
   */
  static async create(): Promise<Sandbox> {
    const wasmMemory = new WebAssembly.Memory({
      initial: MIN_PAGES,
      maximum: MEMORY_LIMIT_BYTES / PAGE_BYTES,
    });
    const variant = newVariant(QUICKJS_NG, { wasmModule: quickJsWasm, wasmMemory });
    // `newVariant` hands back the loader itself; its type also allows a module wrapping it.
    const loader = await variant.importModuleLoader();
    if (typeof loader !== "function") throw new TypeError("QuickJS: no module loader");
    const emscripten = await loader();
    const quickJs = new QuickJSWASMModule(emscripten, new QuickJSFFI(emscripten));
    return new Sandbox(quickJs.newRuntime());
  }

  /** Interrupt checks used so far (tests measure with it). */
  get ticks(): number {
    return this.#ticks;
  }

  /** Whether the whole sandbox ran out of budget: later calls fail without running. */
  get exhausted(): boolean {
    return this.#exhausted;
  }

  /**
   * Loads `code` (compiled by `compileValidator`) in a fresh context and calls its `validate`
   * with `value` and `context` (both JSON). `call: false` only loads it, to check it at save.
   */
  run(code: string, input: { value: unknown; context: unknown }, call = true): SandboxOutcome {
    if (this.#exhausted) {
      return { ok: false, failure: "timeout", message: "The validators' time budget is used up" };
    }
    this.#callTicks = 0;
    const context = this.#runtime.newContext();
    try {
      const loaded = context.evalCode(`${PRELUDE}${code}${EPILOGUE}`, "validator.js", {
        type: "global",
        strict: true,
      });
      if (loaded.error) {
        const message = errorMessage(context, loaded.error);
        loaded.error.dispose();
        return { ok: false, failure: classify(message, "load"), message };
      }
      const entry = loaded.value;
      if (!call) {
        entry.dispose();
        return { ok: true, result: null };
      }
      const json = context.newString(JSON.stringify(input));
      const called = context.callFunction(entry, context.undefined, json);
      json.dispose();
      entry.dispose();
      if (called.error) {
        const message = errorMessage(context, called.error);
        called.error.dispose();
        return { ok: false, failure: classify(message, "error"), message };
      }
      const output = called.value;
      const text = context.typeof(output) === "string" ? context.getString(output) : null;
      output.dispose();
      if (text === null) {
        return { ok: false, failure: "result", message: "validate returned no JSON" };
      }
      if (text.length > MAX_RESULT_CHARS) {
        return { ok: false, failure: "result", message: "validate returned too much" };
      }
      return { ok: true, result: JSON.parse(text) };
    } finally {
      context.dispose();
    }
  }

  dispose(): void {
    this.#runtime.dispose();
  }
}
