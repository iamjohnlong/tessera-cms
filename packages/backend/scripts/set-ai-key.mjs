// Asks for an Anthropic API key without echoing it, then stores it on the Convex deployment.
import { spawnSync } from "node:child_process";
import { stdin, stdout } from "node:process";

function askHidden(question) {
  return new Promise((resolve) => {
    stdout.write(question);
    let key = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", function onData(chunk) {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          resolve(key.trim());
          return;
        }
        if (char === "\u0003") process.exit(130); // Ctrl+C
        if (char === "\u007f")
          key = key.slice(0, -1); // Backspace
        else key += char;
      }
    });
  });
}

if (!stdin.isTTY) {
  console.error("Run this in a terminal: it asks for the key without showing it.");
  process.exit(1);
}
const key = await askHidden("Paste your Anthropic API key (it won't show), then press Enter: ");
if (!key.startsWith("sk-ant-")) {
  console.error(
    "That doesn't look like an Anthropic key (they start with sk-ant-). Nothing was set.",
  );
  process.exit(1);
}
const result = spawnSync("npx", ["convex", "env", "set", "ANTHROPIC_API_KEY", key], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (result.status !== 0) process.exit(result.status ?? 1);
console.log("Done: the Copilot and AI Assist are on.");
