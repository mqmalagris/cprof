/** `cprof mcp add` argument handling: pure, so the many option spellings can be tested directly. */

export class McpUsageError extends Error {}

export const MCP_USAGE = [
  "usage: cprof mcp add <profile> <name> [claude mcp add options] [-- command args]",
  "to copy a server to a profile:   cprof edit <profile> --mcp +<name>",
  "to remove one:                   cprof edit <profile> --mcp -<name>",
  "claude's own options:            claude mcp add --help",
].join("\n");

/** The only scope cprof manages. */
export const USER_SCOPE = "user";
const SCOPE_ARGS = ["-s", USER_SCOPE];

export type McpAdd = {
  profile: string;
  name: string;
  /** Everything to put after `claude mcp add`: the scope, the server name and the user's own options. */
  addArgs: string[];
  dryRun: boolean;
};

/** `-h` or `--help` among cprof's own arguments, that is, before `--`. */
export function wantsHelp(args: string[]): boolean {
  return ownPart(args).some((a) => a === "-h" || a === "--help");
}

const ownPart = (args: string[]) => (args.includes("--") ? args.slice(0, args.indexOf("--")) : args);

/**
 * Splits `cprof mcp add` arguments. The profile and server name come first so cprof never has to
 * understand claude's own options; everything after the name goes to claude in the order typed,
 * minus cprof's --dry-run. Everything after -- belongs to the server's command.
 */
export function parseMcpAdd(args: string[]): McpAdd {
  const head = ownPart(args);
  const tail = args.slice(head.length);
  const badDryRun = head.find((a) => a.startsWith("--dry-run="));
  if (badDryRun) throw new McpUsageError(`--dry-run takes no value (got ${badDryRun})`);
  const dryRun = head.includes("--dry-run");

  const [profile, name, ...options] = head.filter((a) => a !== "--dry-run");
  if (profile === undefined || name === undefined || profile.startsWith("-")) throw new McpUsageError(MCP_USAGE);
  if (name.startsWith("-")) throw new McpUsageError(`the server name must come right after the profile\n${MCP_USAGE}`);
  if (name.trim() === "") throw new McpUsageError("the server name can't be empty");
  if (options.includes("--web"))
    throw new McpUsageError(
      `--web adds a claude.ai connector, which cprof doesn't manage; run it with: cprof ${profile} mcp add --web ...`,
    );

  const { args: passthrough, scopeTyped } = withUserScopeInPlace(options);
  const addArgs = scopeTyped ? [name, ...passthrough, ...tail] : [...SCOPE_ARGS, name, ...passthrough, ...tail];
  return { profile, name, addArgs, dryRun };
}

/**
 * Refuses any scope but user. A user scope the user typed stays exactly where it was (written as
 * `-s user`): dropping it from the middle would let a multi-value option before it, such as
 * `-H "X: y" -s user <url>`, swallow the URL that follows.
 */
function withUserScopeInPlace(options: string[]): { args: string[]; scopeTyped: boolean } {
  const args: string[] = [];
  let scopeTyped = false;
  for (let i = 0; i < options.length; i++) {
    const scope = scopeAt(options[i], options[i + 1]);
    if (scope === undefined) {
      args.push(options[i]);
      continue;
    }
    if (scope.value === undefined) throw new McpUsageError(`${options[i]} needs a value`);
    if (scope.value !== USER_SCOPE)
      throw new McpUsageError(
        `cprof mcp add only adds user-scope servers; for a ${scope.value} server run: claude mcp add -s ${scope.value} ...`,
      );
    args.push(...SCOPE_ARGS);
    scopeTyped = true;
    i += scope.argCount - 1;
  }
  return { args, scopeTyped };
}

/** Reads a -s/--scope option at `arg`: its value and how many arguments it spans. */
function scopeAt(arg: string, next: string | undefined): { value: string | undefined; argCount: number } | undefined {
  if (arg === "-s" || arg === "--scope") return { value: next?.startsWith("-") ? undefined : next, argCount: 2 };
  if (arg.startsWith("--scope=")) return { value: arg.slice("--scope=".length), argCount: 1 };
  // `-suser` and `-s=user` both carry the value in the same argument.
  if (arg.startsWith("-s") && !arg.startsWith("--")) return { value: arg.slice(2).replace(/^=/, "") || undefined, argCount: 1 };
  return undefined;
}

export const MASK = "***";

type MaskedOption = { short: string; long: string; mask: (value: string) => string };

/** `KEY=value` keeps `KEY=`; `Name: value` keeps `Name: `. A value with no name part is hidden whole. */
const keepNamePart = (separator: string, gap: string) => (value: string) => {
  const at = value.indexOf(separator);
  return at === -1 ? MASK : `${value.slice(0, at + separator.length)}${gap}${MASK}`;
};

const ENV_OPTION: MaskedOption = { short: "-e", long: "--env", mask: keepNamePart("=", "") };
const HEADER_OPTION: MaskedOption = { short: "-H", long: "--header", mask: keepNamePart(":", " ") };
const MASKED_OPTIONS = [ENV_OPTION, HEADER_OPTION];

const quoteForDisplay = (a: string) => (a === "" || /[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a);

/**
 * The arguments as cprof prints them, with -e and -H values masked so cprof doesn't echo a token
 * meant for claude. The separate form takes several values (`-e A=1 B=2`) up to the next option;
 * an attached form (`--env=A=1`, `-eA=1`) takes only its own, as claude reads them. Arguments after
 * -- belong to the server's command and are printed as typed.
 */
export function displayArgs(args: string[]): string {
  const out: string[] = [];
  let takingValuesOf: MaskedOption | undefined;
  let afterDashes = false;
  for (const arg of args) {
    if (afterDashes) out.push(arg);
    else if (arg === "--") {
      afterDashes = true;
      out.push(arg);
    } else if (arg.startsWith("-")) {
      takingValuesOf = MASKED_OPTIONS.find((o) => arg === o.short || arg === o.long);
      out.push(takingValuesOf ? arg : (maskAttached(arg) ?? arg));
    } else out.push(takingValuesOf ? takingValuesOf.mask(arg) : arg);
  }
  return out.map(quoteForDisplay).join(" ");
}

/** `--env=K=V`, `-eK=V`, `--header=N: v` and `-HN: v` with their value masked. */
function maskAttached(arg: string): string | undefined {
  for (const o of MASKED_OPTIONS) {
    if (arg.startsWith(`${o.long}=`)) return `${o.long}=${o.mask(arg.slice(o.long.length + 1))}`;
    if (!arg.startsWith("--") && arg.startsWith(o.short)) return `${o.short}${o.mask(arg.slice(o.short.length))}`;
  }
  return undefined;
}
