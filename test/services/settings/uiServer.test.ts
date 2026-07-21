import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import { afterEach, describe, expect, test } from "vitest";

import {
  createSettingsUiServer,
  createSettingsUiServerWithFallback,
} from "@/services/settings/ui/server.ts";
import { ModelCatalogService } from "@/services/settings/ui/modelCatalog.ts";

const servers: http.Server[] = [];
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

async function startServer(modelCatalogService?: ModelCatalogService) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "xling-settings-server-"));
  const home = path.join(root, "home");
  const cwd = path.join(root, "project");
  const uiDirectory = path.join(root, "ui");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(uiDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(uiDirectory, "index.html"),
    "<main>settings</main>",
  );
  temporaryDirectories.push(root);

  const context = await createSettingsUiServer({
    host: "127.0.0.1",
    port: 0,
    token: "test-token",
    cwd,
    homeDirectory: home,
    env: {},
    uiDirectory,
    ...(modelCatalogService ? { modelCatalogService } : {}),
  });
  servers.push(context.server);
  return {
    baseUrl: `http://${context.host}:${context.port}`,
    cwd,
    home,
    uiDirectory,
  };
}

function apiHeaders(): HeadersInit {
  return { "x-xling-settings-token": "test-token" };
}

describe("settings UI server", () => {
  test("serves the SPA and protects configuration APIs", async () => {
    const { baseUrl } = await startServer();

    const page = await fetch(`${baseUrl}/settings`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("settings");

    const handshake = await fetch(`${baseUrl}/settings?token=test-token`, {
      redirect: "manual",
    });
    expect(handshake.status).toBe(302);
    expect(handshake.headers.get("location")).toBe("/settings");
    expect(handshake.headers.get("set-cookie")).toContain(
      "HttpOnly; SameSite=Strict",
    );

    const unauthorized = await fetch(`${baseUrl}/api/settings/catalog`);
    expect(unauthorized.status).toBe(401);

    const cookieCatalog = await fetch(`${baseUrl}/api/settings/catalog`, {
      headers: { cookie: "xling_settings_token=test-token" },
    });
    expect(cookieCatalog.status).toBe(200);

    const catalog = await fetch(`${baseUrl}/api/settings/catalog`, {
      headers: apiHeaders(),
    });
    expect(catalog.status).toBe(200);
    expect(await catalog.json()).toMatchObject({
      tools: [
        { id: "claude" },
        { id: "codex" },
        { id: "pi" },
        { id: "zcode" },
        { id: "droid" },
      ],
    });
  });

  test("validates, saves, and detects revision conflicts", async () => {
    const { baseUrl, home } = await startServer();
    const documentUrl = `${baseUrl}/api/settings/documents/claude-user`;

    const initialResponse = await fetch(documentUrl, { headers: apiHeaders() });
    const initial = (await initialResponse.json()) as {
      revision: string | null;
    };
    expect(initial.revision).toBeNull();

    const invalid = await fetch(documentUrl, {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify({ content: "{ broken", revision: initial.revision }),
    });
    expect(invalid.status).toBe(422);

    const saved = await fetch(documentUrl, {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify({
        content: '{"theme":"light"}\n',
        revision: initial.revision,
      }),
    });
    expect(saved.status).toBe(200);
    const savedDocument = (await saved.json()) as {
      revision: string;
      content: string;
    };
    expect(savedDocument.content).toBe('{\n  "theme": "light"\n}\n');
    expect(
      fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8"),
    ).toBe('{\n  "theme": "light"\n}\n');

    fs.writeFileSync(
      path.join(home, ".claude", "settings.json"),
      '{"theme":"dark"}\n',
      "utf8",
    );
    const conflict = await fetch(documentUrl, {
      method: "PUT",
      headers: apiHeaders(),
      body: JSON.stringify({
        content: '{"theme":"other"}\n',
        revision: savedDocument.revision,
      }),
    });
    expect(conflict.status).toBe(409);
  });

  test("proxies the protected, queryable model metadata catalog", async () => {
    const modelCatalogService = new ModelCatalogService({
      fetcher: async () =>
        new Response(
          JSON.stringify({
            openai: {
              id: "openai",
              name: "OpenAI",
              models: {
                "gpt-test": {
                  id: "gpt-test",
                  name: "GPT Test",
                  description: "Test model",
                  reasoning: true,
                  tool_call: true,
                  structured_output: true,
                  open_weights: false,
                  modalities: { input: ["text", "image"], output: ["text"] },
                  limit: { context: 100_000, output: 20_000 },
                },
              },
            },
          }),
          { status: 200, headers: { ETag: '"test"' } },
        ),
    });
    const { baseUrl } = await startServer(modelCatalogService);

    const unauthorized = await fetch(`${baseUrl}/api/settings/models`);
    expect(unauthorized.status).toBe(401);

    const response = await fetch(
      `${baseUrl}/api/settings/models?capability=reasoning&capability=image-input&limit=10`,
      { headers: apiHeaders() },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 1,
      catalogModelCount: 1,
      models: [{ id: "gpt-test", reasoning: true }],
    });

    const invalid = await fetch(`${baseUrl}/api/settings/models?page=0`, {
      headers: apiHeaders(),
    });
    expect(invalid.status).toBe(400);
  });

  test("falls back to a nearby port when the preferred port is occupied", async () => {
    const fixture = await startServer();
    const occupiedPort = Number(new URL(fixture.baseUrl).port);

    const context = await createSettingsUiServerWithFallback(
      {
        host: "127.0.0.1",
        port: occupiedPort,
        token: "fallback-token",
        cwd: fixture.cwd,
        homeDirectory: fixture.home,
        env: {},
        uiDirectory: fixture.uiDirectory,
      },
      20,
    );
    servers.push(context.server);

    expect(context.port).toBeGreaterThan(occupiedPort);
  });
});
