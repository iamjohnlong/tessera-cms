import { describe, expect, it } from "vitest";
import { addMember, errorCode, newBackend, setupProject, signUp } from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const cleared = {
  productName: null,
  accentColor: null,
  logoStorageId: null,
  faviconStorageId: null,
};

describe("Studio theming", () => {
  it("projects override the install's theme; unset values fall back", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    await owner.mutation(api.branding.update, {
      ...cleared,
      productName: "Acme CMS",
      accentColor: "#E11D48",
    });
    await owner.mutation(api.branding.update, { ...cleared, projectId, accentColor: "#16a34a" });

    // The install's theme is public: the sign-in page reads it signed out.
    expect(await t.query(api.branding.current, {})).toMatchObject({
      productName: "Acme CMS",
      accentColor: "#e11d48",
    });
    expect(await owner.query(api.branding.current, { projectSlug: "demo" })).toMatchObject({
      productName: "Acme CMS",
      accentColor: "#16a34a",
    });
    // Signed out, or not a member: a project's theme stays private.
    expect(await t.query(api.branding.current, { projectSlug: "demo" })).toMatchObject({
      accentColor: "#e11d48",
    });
    const settings = await owner.query(api.branding.settings, { projectId });
    expect(settings).toMatchObject({
      productName: null,
      accentColor: "#16a34a",
      canEdit: true,
      inherited: { productName: "Acme CMS", accentColor: "#e11d48" },
    });

    // Clearing everything deletes the row: defaults again.
    await owner.mutation(api.branding.update, { ...cleared, projectId });
    await owner.mutation(api.branding.update, cleared);
    expect(await owner.query(api.branding.current, { projectSlug: "demo" })).toEqual({
      productName: null,
      accentColor: null,
      logoUrl: null,
      faviconUrl: null,
    });
    expect(await t.run((ctx) => ctx.db.query("branding").collect())).toEqual([]);
  });

  it("checks values, images and who may change them", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    expect(await owner.mutation(api.branding.update, { ...cleared, accentColor: "red" })).toEqual({
      error: { field: "accentColor", message: "Enter a colour as #rrggbb" },
    });
    expect(
      await owner.mutation(api.branding.update, { ...cleared, productName: "x".repeat(41) }),
    ).toMatchObject({ error: { field: "productName" } });
    const store = (type: string) =>
      t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71])], { type })));
    const exists = (id: Id<"_storage">) =>
      t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);

    // A rejected upload is deleted, not left in storage.
    const text = await store("text/plain");
    expect(
      await owner.mutation(api.branding.update, { ...cleared, logoStorageId: text }),
    ).toMatchObject({ error: { field: "logo" } });
    expect(await exists(text)).toBe(false);
    // So is a good upload sent with an invalid value: nothing of that save is kept.
    const orphan = await store("image/png");
    expect(
      await owner.mutation(api.branding.update, {
        ...cleared,
        accentColor: "nope",
        faviconStorageId: orphan,
      }),
    ).toMatchObject({ error: { field: "accentColor" } });
    expect(await exists(orphan)).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("branding").collect())).toEqual([]);

    const png = await store("image/png");
    expect(
      await owner.mutation(api.branding.update, { ...cleared, logoStorageId: png }),
    ).toBeNull();
    expect((await t.query(api.branding.current, {})).logoUrl).toMatch(/^http/);
    // Replacing the logo deletes the old file.
    const next = await store("image/png");
    await owner.mutation(api.branding.update, { ...cleared, logoStorageId: next });
    expect(await exists(png)).toBe(false);

    const member = await signUp(t, "member");
    await member.mutation(api.instance.ensureMember, {});
    expect(await errorCode(member.mutation(api.branding.update, cleared))).toBe("FORBIDDEN");
    expect(await member.query(api.branding.settings, {})).toMatchObject({ canEdit: false });
    const editor = await addMember(t, projectId, "editor", "editor");
    expect(await errorCode(editor.mutation(api.branding.update, { ...cleared, projectId }))).toBe(
      "FORBIDDEN",
    );
  });
});
