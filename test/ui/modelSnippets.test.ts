import { describe, expect, test } from "vitest";

import type {
  ModelCatalogEntry,
  SettingsUiDocumentSummary,
} from "@/domain/types.ts";
import { createModelConfigSnippet } from "@/ui/settings/modelSnippets.ts";

const model: ModelCatalogEntry = {
  key: "openai/gpt-test",
  id: "gpt-test",
  name: "GPT Test",
  description: "Fixture model",
  family: "gpt",
  provider: {
    id: "openai",
    name: "OpenAI",
    npm: "@ai-sdk/openai",
    api: "https://api.example.com/v1",
    env: ["OPENAI_API_KEY"],
  },
  attachment: true,
  reasoning: true,
  reasoningOptions: [{ type: "effort", values: ["low", "high"] }],
  toolCall: true,
  structuredOutput: true,
  temperature: false,
  openWeights: false,
  releaseDate: "2026-05-01",
  lastUpdated: "2026-05-02",
  modalities: { input: ["text", "image"], output: ["text"] },
  limit: { context: 400_000, input: 300_000, output: 100_000 },
  cost: {
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    tiers: [
      { inputTokensAbove: 200_000, input: 2.5, output: 15, cacheRead: 0.25 },
    ],
  },
};

function document(
  id: string,
  tool: SettingsUiDocumentSummary["tool"],
): Pick<SettingsUiDocumentSummary, "id" | "tool"> {
  return { id, tool };
}

describe("settings UI model snippets", () => {
  test("creates Codex top-level model fields", () => {
    const snippet = createModelConfigSnippet(
      model,
      document("codex-user", "codex"),
    );

    expect(snippet.format).toBe("toml");
    expect(snippet.content).toBe(
      'model = "gpt-test"\nmodel_context_window = 400000\n',
    );
  });

  test("maps models.dev metadata to a valid Pi model entry", () => {
    const snippet = createModelConfigSnippet(
      model,
      document("pi-user-models", "pi"),
    );
    const parsed = JSON.parse(snippet.content ?? "{}") as Record<
      string,
      unknown
    >;

    expect(parsed).toMatchObject({
      id: "gpt-test",
      reasoning: true,
      input: ["text", "image"],
      contextWindow: 400_000,
      maxTokens: 100_000,
      cost: {
        input: 1.25,
        output: 10,
        cacheRead: 0.125,
        cacheWrite: 0,
        tiers: [
          {
            inputTokensAbove: 200_000,
            input: 2.5,
            output: 15,
            cacheRead: 0.25,
            cacheWrite: 0,
          },
        ],
      },
    });
  });

  test("creates the same ZCode metadata entry for CLI and App configs", () => {
    const cli = createModelConfigSnippet(
      model,
      document("zcode-cli-config", "zcode"),
    );
    const app = createModelConfigSnippet(
      model,
      document("zcode-app-config", "zcode"),
    );
    const parsed = JSON.parse(cli.content ?? "{}") as Record<string, unknown>;

    expect(app.content).toBe(cli.content);
    expect(parsed).toMatchObject({
      "gpt-test": {
        name: "GPT Test",
        reasoning: true,
        tool_call: true,
        structured_output: true,
        limit: { context: 400_000, output: 100_000 },
        modalities: { input: ["text", "image"] },
        cost: {
          input: 1.25,
          output: 10,
          cache_read: 0.125,
          tiers: [
            {
              input: 2.5,
              output: 15,
              cache_read: 0.25,
              tier: { type: "context", size: 200_000 },
            },
          ],
        },
      },
    });
  });

  test("creates a Droid customModels entry with metadata and placeholders", () => {
    const snippet = createModelConfigSnippet(
      model,
      document("droid-user-settings", "droid"),
    );
    const parsed = JSON.parse(snippet.content ?? "{}") as Record<
      string,
      unknown
    >;

    expect(parsed).toMatchObject({
      model: "gpt-test",
      provider: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "<填写 API Key>",
      maxContextLimit: 400_000,
      maxOutputTokens: 100_000,
      enableThinking: true,
      noImageSupport: false,
    });
  });

  test("does not generate model metadata for preference or MCP files", () => {
    expect(
      createModelConfigSnippet(model, document("zcode-app-settings", "zcode")),
    ).toMatchObject({ applicable: false });
    expect(
      createModelConfigSnippet(model, document("droid-user-mcp", "droid")),
    ).toMatchObject({ applicable: false });
  });
});
