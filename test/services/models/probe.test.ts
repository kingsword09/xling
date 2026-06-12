import { describe, expect, test, vi } from "vitest";

import {
  parseModelsResponse,
  probeModels,
  resolveModelsEndpoint,
} from "@/services/models/probe.ts";
import { ModelProbeError } from "@/utils/errors.ts";

describe("resolveModelsEndpoint", () => {
  test("appends /models when the URL ends with a version segment", () => {
    expect(resolveModelsEndpoint("https://api.openai.com/v1")).toBe(
      "https://api.openai.com/v1/models",
    );
    expect(resolveModelsEndpoint("https://api.openai.com/v2/")).toBe(
      "https://api.openai.com/v2/models",
    );
  });

  test("keeps the URL when it already targets /models", () => {
    expect(resolveModelsEndpoint("https://api.openai.com/v1/models")).toBe(
      "https://api.openai.com/v1/models",
    );
    expect(resolveModelsEndpoint("https://api.openai.com/v1/models/")).toBe(
      "https://api.openai.com/v1/models",
    );
  });

  test("appends /v1/models for a bare origin", () => {
    expect(resolveModelsEndpoint("https://api.example.com")).toBe(
      "https://api.example.com/v1/models",
    );
    expect(resolveModelsEndpoint("https://api.example.com/openai")).toBe(
      "https://api.example.com/openai/v1/models",
    );
  });

  test("rejects empty, malformed, or non-http URLs", () => {
    expect(() => resolveModelsEndpoint("   ")).toThrow(ModelProbeError);
    expect(() => resolveModelsEndpoint("not a url")).toThrow(ModelProbeError);
    expect(() => resolveModelsEndpoint("ftp://api.example.com")).toThrow(
      ModelProbeError,
    );
  });
});

describe("parseModelsResponse", () => {
  test("parses the standard { data: [...] } shape and sorts by id", () => {
    const models = parseModelsResponse({
      data: [
        { id: "gpt-4o", owned_by: "openai", created: 100 },
        { id: "gpt-3.5-turbo" },
      ],
    });

    expect(models).toEqual([
      { id: "gpt-3.5-turbo" },
      { id: "gpt-4o", ownedBy: "openai", created: 100 },
    ]);
  });

  test("tolerates a bare array of strings", () => {
    expect(parseModelsResponse(["b-model", "a-model"])).toEqual([
      { id: "a-model" },
      { id: "b-model" },
    ]);
  });

  test("falls back to name/model fields and skips invalid entries", () => {
    const models = parseModelsResponse({
      data: [{ name: "claude-3" }, { foo: "bar" }, { model: "gemini-pro" }],
    });
    expect(models.map((m) => m.id)).toEqual(["claude-3", "gemini-pro"]);
  });

  test("returns an empty list for unexpected shapes", () => {
    expect(parseModelsResponse({})).toEqual([]);
    expect(parseModelsResponse(null)).toEqual([]);
  });
});

describe("probeModels", () => {
  const ok = (body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  test("sends a Bearer token and returns the resolved endpoint plus models", async () => {
    const fetchImpl = vi.fn(async () =>
      ok({ data: [{ id: "gpt-4o" }, { id: "gpt-3.5-turbo" }] }),
    );

    const result = await probeModels({
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.endpoint).toBe("https://api.openai.com/v1/models");
    expect(result.models.map((m) => m.id)).toEqual([
      "gpt-3.5-turbo",
      "gpt-4o",
    ]);

    const args = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const init = args[1];
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test",
    );
  });

  test("omits the Authorization header when no key is provided", async () => {
    const fetchImpl = vi.fn(async () => ok({ data: [{ id: "local-model" }] }));

    await probeModels({
      baseUrl: "https://api.local/v1",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const args = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const init = args[1];
    expect(
      (init.headers as Record<string, string>).Authorization,
    ).toBeUndefined();
  });

  test("throws ModelProbeError on a non-2xx response", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("unauthorized", { status: 401 }),
    );

    await expect(
      probeModels({
        baseUrl: "https://api.openai.com/v1",
        apiKey: "bad",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(ModelProbeError);
  });

  test("throws ModelProbeError when the response is not JSON", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("<html>nope</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );

    await expect(
      probeModels({
        baseUrl: "https://api.openai.com/v1",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(ModelProbeError);
  });

  test("throws ModelProbeError when no models are returned", async () => {
    const fetchImpl = vi.fn(async () => ok({ data: [] }));

    await expect(
      probeModels({
        baseUrl: "https://api.openai.com/v1",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(ModelProbeError);
  });
});
