// Compiled into a stand-in `claude` binary for the CLI tests. It records how it was called and
// applies `claude mcp add/add-json/remove -s user` to the same .claude.json the real CLI would.
// FAKE_CLAUDE_MCP_NOOP makes `mcp add` exit 0 without writing anything; FAKE_CLAUDE_BREAK_CONFIG=<path>
// turns that file into a folder during `mcp add`, so cprof's save afterwards fails.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const configDir = process.env.CLAUDE_CONFIG_DIR ?? null;
appendFileSync(process.env.FAKE_CLAUDE_LOG!, `${JSON.stringify({ args, configDir })}\n`);

if (args[0] === "mcp") {
  if (process.env.FAKE_CLAUDE_FAIL_MCP) process.exit(3);
  const file = configDir ? join(configDir, ".claude.json") : join(homedir(), ".claude.json");
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data.mcpServers ??= {};
  // mcp <sub> [...] with `-s user` anywhere before `--`; the first other argument is the server name.
  const [, sub, ...afterSub] = args;
  const end = afterSub.includes("--") ? afterSub.indexOf("--") : afterSub.length;
  const scopeAt = afterSub.findIndex((a, i) => a === "-s" && i < end);
  const [name, ...rest] = scopeAt === -1 ? afterSub : [...afterSub.slice(0, scopeAt), ...afterSub.slice(scopeAt + 2)];
  if (sub === "add-json") data.mcpServers[name] = JSON.parse(rest[0]);
  else if (sub === "add") {
    if (!process.env.FAKE_CLAUDE_MCP_NOOP) data.mcpServers[name] = { addedWith: rest };
    // Stands in for profiles.json becoming unwritable between claude's run and cprof saving it.
    if (process.env.FAKE_CLAUDE_BREAK_CONFIG) {
      rmSync(process.env.FAKE_CLAUDE_BREAK_CONFIG);
      mkdirSync(process.env.FAKE_CLAUDE_BREAK_CONFIG);
    }
  } else delete data.mcpServers[name];
  writeFileSync(file, JSON.stringify(data));
}

process.exit(Number(process.env.FAKE_CLAUDE_EXIT ?? 0));
