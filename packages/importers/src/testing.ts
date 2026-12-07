import { readFileSync } from "node:fs";

/** A fixture file's text, from `src/__fixtures__`. Tests only. */
export const fixture = (name: string): string =>
  readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
