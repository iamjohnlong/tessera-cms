import { AUDIT_ACTIONS } from "@tessera-cms/backend/convex/lib/auditActions";
import { describe, expect, test, vi } from "vitest";
import { en } from "~/i18n/locales/en";

// Messages come back as their keys, so the test sees which message each action uses.
vi.mock("~/i18n", () => ({ t: (key: string) => key, locale: () => "en" }));

const { ACTIONS } = await import("./auditActions");

describe("audit action labels", () => {
  test.each(AUDIT_ACTIONS)("%s has a filter label and a row sentence", (action) => {
    const info = ACTIONS[action];
    expect(info, `${action} has no entry in ACTIONS`).toBeDefined();
    expect(Object.keys(en)).toContain(info?.label);
    expect(Object.keys(en)).toContain(info?.describe({}));
  });
});
