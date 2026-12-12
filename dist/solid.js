import {
  connect
} from "./chunk-MTPNJG3O.js";
import "./chunk-7J7OHP2S.js";
import "./chunk-LVEB367P.js";

// src/solid.ts
import { createSignal, onCleanup } from "solid-js";
function createAppSdk(options) {
  const [sdk, setSdk] = createSignal();
  let live = true;
  connect(options).then(
    (connected) => {
      if (live) setSdk(() => connected);
      else connected.destroy();
    },
    () => void 0
  );
  onCleanup(() => {
    live = false;
    sdk()?.destroy();
  });
  return sdk;
}
function fromEvent(sdk, event, read) {
  const [version, setVersion] = createSignal(0);
  onCleanup(sdk.on(event, () => setVersion((current) => current + 1)));
  return () => {
    version();
    return read();
  };
}
function createFieldValue(sdk) {
  const field = sdk.field;
  if (!field) throw new Error("Not a field location");
  const value = fromEvent(sdk, "field.value", () => field.value());
  return [value, (next) => field.setValue(next)];
}
function createFieldState(sdk) {
  const field = sdk.field;
  if (!field) throw new Error("Not a field location");
  return {
    errors: fromEvent(sdk, "field.errors", () => field.errors()),
    disabled: fromEvent(sdk, "field.disabled", () => field.disabled())
  };
}
function createEntryData(sdk) {
  return fromEvent(sdk, "entry.data", () => sdk.entry?.data() ?? {});
}
function createTheme(sdk) {
  return fromEvent(sdk, "theme", () => sdk.theme());
}
function createLocale(sdk) {
  return fromEvent(sdk, "locale", () => sdk.locale());
}
function createAutoResize(sdk) {
  onCleanup(sdk.autoResize());
}
export {
  createAppSdk,
  createAutoResize,
  createEntryData,
  createFieldState,
  createFieldValue,
  createLocale,
  createTheme
};
