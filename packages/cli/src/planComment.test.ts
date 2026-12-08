import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The GitHub Action's comment script is CommonJS (actions/github-script `require`s it).
const postPlanComment: (args: {
  github: unknown;
  context: unknown;
  output: string;
  exitCode: number;
  config: string;
}) => Promise<{ action: string; id: number }> = createRequire(import.meta.url)(
  "../../../.github/actions/tessera/plan-comment.cjs",
);

/** A fake Octokit holding one pull request's comments. */
function fakeGithub(comments: { id: number; body: string }[]) {
  const calls: string[] = [];
  const listComments = async () => ({ data: comments });
  return {
    calls,
    comments,
    github: {
      paginate: async (method: typeof listComments) => (await method()).data,
      rest: {
        issues: {
          listComments,
          async createComment({ body }: { body: string }) {
            calls.push("create");
            const comment = { id: comments.length + 100, body };
            comments.push(comment);
            return { data: comment };
          },
          async updateComment({ comment_id, body }: { comment_id: number; body: string }) {
            calls.push(`update ${comment_id}`);
            const comment = comments.find((candidate) => candidate.id === comment_id);
            if (comment) comment.body = body;
          },
        },
      },
    },
  };
}

const context = {
  repo: { owner: "acme", repo: "site" },
  payload: { pull_request: { number: 7, head: { sha: "0123456789abcdef" } } },
};

describe("the plan comment", () => {
  it("creates one comment per config and updates it on later pushes", async () => {
    const fake = fakeGithub([{ id: 1, body: "Looks good!" }]);
    const plan = 'Changes to demo/main:\nSettings:\n  + stage QA "QA" #2563eb';
    const first = await postPlanComment({
      github: fake.github,
      context,
      output: plan,
      exitCode: 0,
      config: "./tessera.config.ts",
    });
    expect(first.action).toBe("created");
    const body = fake.comments.at(-1)?.body ?? "";
    expect(body.startsWith("<!-- tessera-plan:./tessera.config.ts -->")).toBe(true);
    expect(body).toContain("Merging applies these changes.");
    expect(body).toContain(
      '```diff\nChanges to demo/main:\nSettings:\n  + stage QA "QA" #2563eb\n```',
    );
    expect(body).toContain("Updated for 0123456");

    const second = await postPlanComment({
      github: fake.github,
      context,
      output: "demo/main already matches tessera.config.ts.",
      exitCode: 0,
      config: "./tessera.config.ts",
    });
    expect(second).toEqual({ action: "updated", id: first.id });
    expect(fake.comments).toHaveLength(2);
    expect(fake.comments.at(-1)?.body).toContain("No changes: the environment matches the config.");

    // A failed plan says so; another config gets its own comment.
    await postPlanComment({
      github: fake.github,
      context,
      output: "STALE_CHANGESET: …",
      exitCode: 1,
      config: "./other/tessera.config.ts",
    });
    expect(fake.calls).toEqual(["create", `update ${first.id}`, "create"]);
    expect(fake.comments.at(-1)?.body).toContain("**The plan failed** (exit code 1).");
  });

  it("refuses events that aren't pull requests", async () => {
    await expect(
      postPlanComment({
        github: fakeGithub([]).github,
        context: { repo: context.repo, payload: {} },
        output: "",
        exitCode: 0,
        config: "tessera.config.ts",
      }),
    ).rejects.toThrow("Not a pull request event");
  });
});
