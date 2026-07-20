import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";

import {
  SettingsUiStore,
  validateSettingsUiContent,
} from "@/services/settings/ui/store.ts";

const temporaryDirectories: string[] = [];

function createStore() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "xling-settings-ui-"));
  const cwd = path.join(home, "project");
  fs.mkdirSync(cwd, { recursive: true });
  temporaryDirectories.push(home);
  return {
    home,
    cwd,
    store: new SettingsUiStore({
      cwd,
      homeDirectory: home,
      platform: process.platform,
      env: {},
    }),
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("SettingsUiStore", () => {
  test("reads missing files as editable defaults", () => {
    const { store } = createStore();
    const document = store.readDocument("pi-user-models");

    expect(document).toMatchObject({
      exists: false,
      revision: null,
      content: "{\n}\n",
      validation: { valid: true },
    });
  });

  test("validates JSON objects and TOML", () => {
    expect(validateSettingsUiContent("json", "[]")).toMatchObject({
      valid: false,
    });
    expect(validateSettingsUiContent("json", '{"ok": true}')).toEqual({
      valid: true,
    });
    expect(validateSettingsUiContent("toml", 'model = "gpt-5"')).toEqual({
      valid: true,
    });
    expect(validateSettingsUiContent("toml", "model = [")).toMatchObject({
      valid: false,
    });
  });

  test("saves atomically and backs up the previous content", async () => {
    const { home, store } = createStore();
    const configPath = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{"theme":"old"}\n', "utf8");

    const current = store.readDocument("claude-user");
    expect(current?.revision).toEqual(expect.any(String));

    const result = await store.saveDocument(
      "claude-user",
      '{"theme":"new"}\n',
      current?.revision ?? null,
    );

    expect(result.status).toBe("saved");
    expect(fs.readFileSync(configPath, "utf8")).toBe(
      '{\n  "theme": "new"\n}\n',
    );
    expect(fs.readFileSync(`${configPath}.bak`, "utf8")).toBe(
      '{"theme":"old"}\n',
    );
  });

  test("creates Factory Droid configuration inside the fixed .factory allowlist", async () => {
    const { home, store } = createStore();
    const current = store.readDocument("droid-user-settings");
    const result = await store.saveDocument(
      "droid-user-settings",
      '{"theme":"dark"}\n',
      current?.revision ?? null,
    );

    expect(result.status).toBe("saved");
    expect(
      fs.readFileSync(path.join(home, ".factory", "settings.json"), "utf8"),
    ).toBe('{\n  "theme": "dark"\n}\n');
  });

  test("rejects invalid content without touching the file", async () => {
    const { home, store } = createStore();
    const configPath = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{"ok":true}\n', "utf8");
    const current = store.readDocument("claude-user");

    const result = await store.saveDocument(
      "claude-user",
      "{ broken",
      current?.revision ?? null,
    );

    expect(result.status).toBe("invalid");
    expect(fs.readFileSync(configPath, "utf8")).toBe('{"ok":true}\n');
  });

  test("detects edits made after the document was loaded", async () => {
    const { home, store } = createStore();
    const configPath = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{"version":1}\n', "utf8");
    const current = store.readDocument("claude-user");

    fs.writeFileSync(configPath, '{"version":2}\n', "utf8");
    const result = await store.saveDocument(
      "claude-user",
      '{"version":3}\n',
      current?.revision ?? null,
    );

    expect(result.status).toBe("conflict");
    expect(result.document?.content).toBe('{"version":2}\n');
    expect(fs.readFileSync(configPath, "utf8")).toBe('{"version":2}\n');
  });
});
