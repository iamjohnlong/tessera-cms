/** `.wasm` imports: Convex's bundler (and vite-plugin-wasm-module in tests) compiles them. */
declare module "*.wasm" {
  const wasmModule: WebAssembly.Module;
  export default wasmModule;
}
