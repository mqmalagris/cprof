import { describe, expect, test } from "bun:test";
import { displayArgs, McpUsageError, parseMcpAdd, wantsHelp } from "../src/mcp";

describe("parseMcpAdd", () => {
  const url = ["--transport", "http", "https://notes.example/mcp"];

  test("takes the profile and server name, and puts -s user before the name when none was typed", () => {
    expect(parseMcpAdd(["personal", "notes", ...url])).toEqual({
      profile: "personal",
      name: "notes",
      addArgs: ["-s", "user", "notes", ...url],
      dryRun: false,
    });
  });

  test("keeps a typed user scope where it was typed, in every spelling, and sends it once", () => {
    for (const scope of [["-s", "user"], ["--scope", "user"], ["--scope=user"], ["-suser"], ["-s=user"]])
      expect(parseMcpAdd(["personal", "notes", "-H", "X-Key: abc", ...scope, "https://x.example/mcp"]).addArgs).toEqual([
        "notes",
        "-H",
        "X-Key: abc",
        "-s",
        "user",
        "https://x.example/mcp",
      ]);
  });

  test("refuses every other scope, in every spelling", () => {
    for (const scope of [["-s", "project"], ["--scope", "local"], ["--scope=project"], ["-slocal"], ["-s=project"]])
      expect(() => parseMcpAdd(["personal", "notes", ...scope, ...url])).toThrow("only adds user-scope servers");
    expect(() => parseMcpAdd(["personal", "notes", "-s=project", ...url])).toThrow("claude mcp add -s project");
  });

  test("refuses a scope flag with no value, at the end or before another option", () => {
    expect(() => parseMcpAdd(["personal", "notes", "-s"])).toThrow("-s needs a value");
    expect(() => parseMcpAdd(["personal", "notes", "-s", ...url])).toThrow("-s needs a value");
  });

  test("refuses --web", () => {
    expect(() => parseMcpAdd(["personal", "notes", "--web", "https://notes.example/mcp"])).toThrow("--web adds a claude.ai connector");
  });

  test("--dry-run counts anywhere before --, and is left for the server's command after it", () => {
    expect(parseMcpAdd(["--dry-run", "personal", "notes", ...url])).toMatchObject({ dryRun: true, addArgs: ["-s", "user", "notes", ...url] });
    expect(parseMcpAdd(["personal", "notes", "--dry-run", ...url])).toMatchObject({ dryRun: true, addArgs: ["-s", "user", "notes", ...url] });
    expect(parseMcpAdd(["personal", "tool", "--", "my-tool", "--dry-run"])).toMatchObject({
      dryRun: false,
      addArgs: ["-s", "user", "tool", "--", "my-tool", "--dry-run"],
    });
  });

  test("refuses --dry-run with a value", () => {
    expect(() => parseMcpAdd(["personal", "notes", "--dry-run=true", ...url])).toThrow("--dry-run takes no value");
  });

  test("scope and --web after -- belong to the server's command", () => {
    expect(parseMcpAdd(["personal", "tool", "--", "my-tool", "-s", "project", "--web"]).addArgs).toEqual([
      "-s",
      "user",
      "tool",
      "--",
      "my-tool",
      "-s",
      "project",
      "--web",
    ]);
  });

  test("leaves an empty remainder to claude's own validation", () => {
    expect(parseMcpAdd(["personal", "notes"]).addArgs).toEqual(["-s", "user", "notes"]);
    expect(parseMcpAdd(["personal", "notes", "--"]).addArgs).toEqual(["-s", "user", "notes", "--"]);
  });

  test("needs a profile and a non-empty name, with the name right after the profile", () => {
    expect(() => parseMcpAdd([])).toThrow("usage: cprof mcp add <profile> <name>");
    expect(() => parseMcpAdd(["personal"])).toThrow("usage: cprof mcp add <profile> <name>");
    expect(() => parseMcpAdd(["personal", "--transport", "http", "notes"])).toThrow(
      "the server name must come right after the profile",
    );
    expect(() => parseMcpAdd(["-s", "user", "personal", "notes"])).toThrow(McpUsageError);
    expect(() => parseMcpAdd(["personal", " "])).toThrow("the server name can't be empty");
  });
});

describe("wantsHelp", () => {
  test("sees -h and --help among cprof's own arguments only", () => {
    expect(wantsHelp(["personal", "notes", "--help"])).toBe(true);
    expect(wantsHelp(["-h"])).toBe(true);
    expect(wantsHelp(["personal", "tool", "--", "my-tool", "--help"])).toBe(false);
  });
});

describe("displayArgs", () => {
  test("masks -e values, including several after one -e and the attached forms", () => {
    expect(displayArgs(["-e", "A=1", "B=2", "--env=C=3", "--env", "D=4", "-eE=5", "--", "cmd"])).toBe(
      "-e A=*** B=*** --env=C=*** --env D=*** -eE=*** -- cmd",
    );
  });

  test("masks -H values after the header name", () => {
    expect(displayArgs(["-H", "X-Key:abc", "--header=X-Other:v", "-HX-Third:w"])).toBe(
      '-H "X-Key: ***" "--header=X-Other: ***" "-HX-Third: ***"',
    );
  });

  test("masks a value with no name part entirely", () => {
    expect(displayArgs(["-e", "justsecret", "-H", "nocolon"])).toBe("-e *** -H ***");
  });

  test("an attached -e or -H takes only its own value, so the URL after it shows", () => {
    expect(displayArgs(["notes", "--env=A=1", "https://x.example/mcp"])).toBe("notes --env=A=*** https://x.example/mcp");
    expect(displayArgs(["notes", "-HX-Key: v", "https://x.example/mcp"])).toBe('notes "-HX-Key: ***" https://x.example/mcp');
  });

  test("stops masking at the next option and leaves everything after -- as typed", () => {
    expect(displayArgs(["-e", "A=1", "--transport", "http", "https://x.example/mcp"])).toBe(
      "-e A=*** --transport http https://x.example/mcp",
    );
    expect(displayArgs(["--", "tool", "-e", "TOKEN=visible"])).toBe("-- tool -e TOKEN=visible");
  });

  test("quotes arguments with spaces or quotes, escaping inner quotes", () => {
    expect(displayArgs(["-H", "Authorization: Bearer abc"])).toBe('-H "Authorization: ***"');
    expect(displayArgs(["--", "tool", 'a "b" c', ""])).toBe('-- tool "a \\"b\\" c" ""');
  });
});
