import { describe, expect, test } from "vitest";

import {
  ModelCatalogService,
  MODELS_DEV_CATALOG_URL,
} from "@/services/settings/ui/modelCatalog.ts";
import { ModelCatalogError } from "@/utils/errors.ts";

const fixture = {
  openai: {
    id: "openai",
    name: "OpenAI",
    npm: "@ai-sdk/openai",
    env: ["OPENAI_API_KEY"],
    models: {
      "gpt-reason": {
        id: "gpt-reason",
        name: "GPT Reason",
        description: "Reasoning model with tools and image input",
        family: "gpt",
        attachment: true,
        reasoning: true,
        reasoning_options: [
          { type: "effort", values: ["low", "medium", "high"] },
        ],
        tool_call: true,
        structured_output: true,
        temperature: false,
        open_weights: false,
        release_date: "2026-05-01",
        last_updated: "2026-05-03",
        modalities: { input: ["text", "image"], output: ["text"] },
        limit: { context: 400_000, input: 300_000, output: 100_000 },
        cost: {
          input: 1.25,
          output: 10,
          cache_read: 0.125,
          tiers: [
            {
              input: 2.5,
              output: 15,
              tier: { type: "context", size: 200_000 },
            },
          ],
        },
      },
      "gpt-small": {
        id: "gpt-small",
        name: "GPT Small",
        description: "Small text model",
        attachment: false,
        reasoning: false,
        tool_call: false,
        open_weights: false,
        release_date: "2025-01-01",
        last_updated: "2025-01-01",
        modalities: { input: ["text"], output: ["text"] },
        limit: { context: 32_000, output: 8_000 },
        cost: { input: 0.1, output: 0.4 },
      },
    },
  },
  local: {
    id: "local",
    name: "Local Models",
    api: "http://127.0.0.1:11434/v1",
    models: {
      "qwen-open": {
        id: "qwen-open",
        name: "Qwen Open",
        description: "Open-weight tool model",
        reasoning: true,
        tool_call: true,
        structured_output: false,
        open_weights: true,
        release_date: "2026-02-01",
        last_updated: "2026-02-02",
        modalities: { input: ["text"], output: ["text"] },
        limit: { context: 128_000, output: 32_000 },
      },
    },
  },
};

function catalogResponse(etag = '"catalog-v1"'): Response {
  return new Response(JSON.stringify(fixture), {
    status: 200,
    headers: { "Content-Type": "application/json", ETag: etag },
  });
}

describe("settings UI model catalog", () => {
  test("normalizes, searches, filters, sorts, and paginates models", async () => {
    const service = new ModelCatalogService({
      fetcher: async () => catalogResponse(),
      now: () => Date.UTC(2026, 6, 20, 10, 0, 0),
    });

    const filtered = await service.query({
      query: "reason tools",
      capabilities: ["reasoning", "image-input", "tool-call"],
      sort: "context",
      pageSize: 1,
    });

    expect(filtered.source).toEqual({
      name: "models.dev",
      url: MODELS_DEV_CATALOG_URL,
      fetchedAt: "2026-07-20T10:00:00.000Z",
      stale: false,
    });
    expect(filtered.catalogModelCount).toBe(3);
    expect(filtered.catalogProviderCount).toBe(2);
    expect(filtered.total).toBe(1);
    expect(filtered.models[0]).toMatchObject({
      key: "openai/gpt-reason",
      id: "gpt-reason",
      reasoning: true,
      toolCall: true,
      structuredOutput: true,
      modalities: { input: ["text", "image"] },
      limit: { context: 400_000, output: 100_000 },
      cost: {
        input: 1.25,
        cacheRead: 0.125,
        tiers: [{ inputTokensAbove: 200_000 }],
      },
    });

    const paged = await service.query({
      sort: "context",
      pageSize: 1,
      page: 2,
    });
    expect(paged.pageCount).toBe(3);
    expect(paged.page).toBe(2);
    expect(paged.models[0]?.id).toBe("qwen-open");
  });

  test("uses TTL caching and conditional ETag revalidation", async () => {
    let now = 1_000;
    const requests: RequestInit[] = [];
    const service = new ModelCatalogService({
      now: () => now,
      cacheTtlMs: 100,
      fetcher: async (_input, init) => {
        requests.push(init ?? {});
        return requests.length === 1
          ? catalogResponse()
          : new Response(null, { status: 304 });
      },
    });

    await service.query();
    await service.query();
    expect(requests).toHaveLength(1);

    now = 1_101;
    const revalidated = await service.query();
    expect(requests).toHaveLength(2);
    expect(new Headers(requests[1]?.headers).get("if-none-match")).toBe(
      '"catalog-v1"',
    );
    expect(revalidated.source.fetchedAt).toBe("1970-01-01T00:00:01.101Z");
    expect(revalidated.source.stale).toBe(false);
  });

  test("returns stale cached data when revalidation fails", async () => {
    let now = 1_000;
    let requestCount = 0;
    const service = new ModelCatalogService({
      now: () => now,
      cacheTtlMs: 10,
      fetcher: async () => {
        requestCount += 1;
        if (requestCount === 1) return catalogResponse();
        throw new Error("offline");
      },
    });

    await service.query();
    now = 1_020;
    const stale = await service.query();
    const staleAgain = await service.query();

    expect(stale.source.stale).toBe(true);
    expect(stale.models).toHaveLength(3);
    expect(staleAgain.source.stale).toBe(true);
    expect(requestCount).toBe(2);
  });

  test("rejects an unusable upstream payload", async () => {
    const service = new ModelCatalogService({
      fetcher: async () =>
        new Response(JSON.stringify({ invalid: { models: {} } }), {
          status: 200,
        }),
    });

    await expect(service.query()).rejects.toBeInstanceOf(ModelCatalogError);
  });
});
