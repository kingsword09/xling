import path from "node:path";
import { describe, expect, test } from "vitest";

import { resolveSettingsUiCatalog } from "@/services/settings/ui/catalog.ts";

describe("settings UI catalog", () => {
  test("resolves POSIX paths and documented environment overrides", () => {
    const catalog = resolveSettingsUiCatalog({
      cwd: "/work/example",
      homeDirectory: "/home/alice",
      platform: "linux",
      env: {
        CLAUDE_CONFIG_DIR: "~/custom-claude",
        CODEX_HOME: "/opt/codex-home",
        PI_CODING_AGENT_DIR: "relative-pi",
      },
    });
    const documents = new Map(
      catalog.documents.map((document) => [document.id, document]),
    );

    expect(documents.get("claude-user")?.path).toBe(
      "/home/alice/custom-claude/settings.json",
    );
    expect(documents.get("codex-user")?.path).toBe(
      "/opt/codex-home/config.toml",
    );
    expect(documents.get("pi-user-settings")?.path).toBe(
      "/work/example/relative-pi/settings.json",
    );
    expect(documents.get("pi-project-settings")?.path).toBe(
      "/work/example/.pi/settings.json",
    );
    expect(documents.get("zcode-app-config")?.path).toBe(
      "/home/alice/.zcode/v2/config.json",
    );
    expect(documents.get("zcode-cli-config")?.path).toBe(
      "/home/alice/.zcode/cli/config.json",
    );
    expect(documents.get("droid-user-settings")?.path).toBe(
      "/home/alice/.factory/settings.json",
    );
    expect(documents.get("droid-project-mcp")?.path).toBe(
      "/work/example/.factory/mcp.json",
    );
    expect(documents.get("claude-user")?.displayPath).toBe(
      "~/custom-claude/settings.json",
    );

    const zcodeDocuments = catalog.documents.filter(
      (document) => document.tool === "zcode",
    );
    expect(zcodeDocuments[0]).toMatchObject({
      id: "zcode-cli-config",
      label: "CLI Agent 主配置",
      source: "cli",
    });
  });

  test("uses Windows path semantics", () => {
    const catalog = resolveSettingsUiCatalog({
      cwd: "D:\\projects\\demo",
      homeDirectory: "C:\\Users\\Alice",
      platform: "win32",
      env: {},
    });
    const documents = new Map(
      catalog.documents.map((document) => [document.id, document]),
    );

    expect(documents.get("codex-user")?.path).toBe(
      "C:\\Users\\Alice\\.codex\\config.toml",
    );
    expect(documents.get("pi-project-settings")?.path).toBe(
      "D:\\projects\\demo\\.pi\\settings.json",
    );
    expect(documents.get("zcode-app-settings")?.displayPath).toBe(
      path.win32.join("~", ".zcode", "v2", "setting.json"),
    );
    expect(documents.get("droid-user-mcp")?.path).toBe(
      "C:\\Users\\Alice\\.factory\\mcp.json",
    );
    expect(documents.get("droid-project-local")?.path).toBe(
      "D:\\projects\\demo\\.factory\\settings.local.json",
    );
  });

  test("never exposes credential stores or runtime data", () => {
    const catalog = resolveSettingsUiCatalog({
      cwd: "/work/example",
      homeDirectory: "/home/alice",
      platform: "linux",
      env: {},
    });
    const paths = catalog.documents.map((document) => document.path);

    expect(catalog.tools.map((tool) => tool.id)).toEqual([
      "claude",
      "codex",
      "pi",
      "zcode",
      "droid",
    ]);
    expect(paths).not.toContain(expect.stringContaining("auth.json"));
    expect(paths).not.toContain(expect.stringContaining("credentials.json"));
    expect(paths).not.toContain(expect.stringContaining(".sqlite"));
    expect(paths).not.toContain(expect.stringContaining("/log/"));
    expect(paths).not.toContain(expect.stringContaining("history.json"));
    expect(paths).not.toContain(expect.stringContaining("sessions"));
    expect(paths).not.toContain(expect.stringContaining("auth.v2"));
  });
});
