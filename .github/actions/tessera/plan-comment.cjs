// Posts `tessera plan` output on a pull request as one comment per config, updated in place on
// every push. Called from action.yml through actions/github-script, which passes `github`
// (an authenticated Octokit) and `context`.

/** The hidden marker that finds this config's comment again. */
const markerOf = (config) => `<!-- tessera-plan:${config} -->`;

/** GitHub comments hold up to 65,536 characters; long plans are cut with a note. */
const MAX_OUTPUT = 60000;

/** The comment's Markdown for a plan's output and exit code. */
function planBody({ output, exitCode, config, sha }) {
  const text = output.trim() || "(no output)";
  const cut =
    text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n… (cut; see the job log)` : text;
  const status =
    exitCode !== 0
      ? `**The plan failed** (exit code ${exitCode}).`
      : /already matches/.test(text)
        ? "No changes: the environment matches the config."
        : "Merging applies these changes.";
  return [
    markerOf(config),
    `### Tessera plan for \`${config}\``,
    "",
    status,
    "",
    "```diff",
    // Backticks can't end the fence early.
    cut.replace(/```/g, "ˋˋˋ"),
    "```",
    "",
    `<sub>Updated for ${sha ? sha.slice(0, 7) : "this push"}.</sub>`,
  ].join("\n");
}

/** Creates the plan comment, or updates the one an earlier push made. Returns what it did. */
async function postPlanComment({ github, context, output, exitCode, config }) {
  const issue = context.payload.pull_request;
  if (!issue) throw new Error("Not a pull request event: there's nowhere to comment");
  const { owner, repo } = context.repo;
  const body = planBody({ output, exitCode, config, sha: issue.head?.sha });
  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: issue.number,
    per_page: 100,
  });
  // By its marker alone: the comment's author depends on the token (the Actions bot, or a PAT's user).
  const existing = comments.find((comment) => comment.body?.startsWith(markerOf(config)));
  if (existing) {
    await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
    return { action: "updated", id: existing.id };
  }
  const { data } = await github.rest.issues.createComment({
    owner,
    repo,
    issue_number: issue.number,
    body,
  });
  return { action: "created", id: data.id };
}

module.exports = postPlanComment;
module.exports.planBody = planBody;
