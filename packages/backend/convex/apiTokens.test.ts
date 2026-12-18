import { describe, expect, it } from "vitest";
import { newBackend, setupProject } from "../test/setup";
import { api } from "./_generated/api";
import { findToken, generateSecret, hashToken, TOKEN_LOOKUP_LENGTH } from "./lib/apiTokens";

describe("API tokens", () => {
  it("keeps accepting tokens issued with the tsr_ prefix before the rename to Zelto", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    const { tokenId, token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    expect(token).toMatch(/^zlt_/);

    // A token issued before the rename: same row shape, `tsr_` secret.
    const earlier = generateSecret("tsr_");
    await t.run(async (ctx) => {
      await ctx.db.patch(tokenId, {
        prefix: earlier.slice(0, TOKEN_LOOKUP_LENGTH),
        hash: await hashToken(earlier),
      });
    });
    await t.run(async (ctx) => {
      expect((await findToken(ctx.db, earlier))?.projectId).toBe(projectId);
      expect(await findToken(ctx.db, token)).toBeNull();
      expect(await findToken(ctx.db, `xyz_${earlier.slice(4)}`)).toBeNull();
    });
  });
});
