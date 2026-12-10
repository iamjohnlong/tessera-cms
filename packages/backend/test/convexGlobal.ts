/**
 * The Geospatial component's client refuses to load outside Convex: it checks for the runtime's
 * `Convex` global when imported, and the schema imports it (through lib/entryStore.ts and
 * lib/geo.ts) before convex-test installs that global on its first call. A stand-in until then.
 */
if (!("Convex" in globalThis)) Object.assign(globalThis, { Convex: {} });
