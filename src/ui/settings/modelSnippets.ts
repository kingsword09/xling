import type {
  ModelCatalogEntry,
  ModelCatalogPrice,
  ModelCatalogPriceTier,
  SettingsUiDocumentSummary,
} from "@/domain/types.ts";

export interface ModelConfigSnippet {
  applicable: boolean;
  title: string;
  note: string;
  format: "json" | "toml" | "text";
  content?: string;
}

function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function tomlString(value: string): string {
  return `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")}"`;
}

function piTier(
  tier: ModelCatalogPriceTier,
  fallback: Required<Pick<ModelCatalogPrice, "input" | "output">> & {
    cacheRead: number;
    cacheWrite: number;
  },
) {
  return {
    inputTokensAbove: tier.inputTokensAbove ?? 0,
    input: tier.input ?? fallback.input,
    output: tier.output ?? fallback.output,
    cacheRead: tier.cacheRead ?? fallback.cacheRead,
    cacheWrite: tier.cacheWrite ?? fallback.cacheWrite,
  };
}

function piCost(cost: ModelCatalogPrice) {
  const base = {
    input: cost.input ?? 0,
    output: cost.output ?? 0,
    cacheRead: cost.cacheRead ?? 0,
    cacheWrite: cost.cacheWrite ?? 0,
  };
  const tiers = (cost.tiers ?? []).filter(
    (tier) => tier.inputTokensAbove !== undefined,
  );
  return {
    ...base,
    ...(tiers.length ? { tiers: tiers.map((tier) => piTier(tier, base)) } : {}),
  };
}

function zcodeCost(cost: ModelCatalogPrice) {
  const tiers = (cost.tiers ?? []).filter(
    (tier) => tier.inputTokensAbove !== undefined,
  );
  return {
    ...(cost.input === undefined ? {} : { input: cost.input }),
    ...(cost.output === undefined ? {} : { output: cost.output }),
    ...(cost.cacheRead === undefined ? {} : { cache_read: cost.cacheRead }),
    ...(cost.cacheWrite === undefined ? {} : { cache_write: cost.cacheWrite }),
    ...(cost.reasoning === undefined ? {} : { reasoning: cost.reasoning }),
    ...(cost.inputAudio === undefined ? {} : { input_audio: cost.inputAudio }),
    ...(cost.outputAudio === undefined
      ? {}
      : { output_audio: cost.outputAudio }),
    ...(tiers.length
      ? {
          tiers: tiers.map((tier) => ({
            ...(tier.input === undefined ? {} : { input: tier.input }),
            ...(tier.output === undefined ? {} : { output: tier.output }),
            ...(tier.cacheRead === undefined
              ? {}
              : { cache_read: tier.cacheRead }),
            ...(tier.cacheWrite === undefined
              ? {}
              : { cache_write: tier.cacheWrite }),
            tier: { type: "context", size: tier.inputTokensAbove },
          })),
        }
      : {}),
  };
}

function createClaudeSnippet(model: ModelCatalogEntry): ModelConfigSnippet {
  return {
    applicable: true,
    title: "Claude 模型环境变量",
    note: "合并到 settings.json 的 env 对象。Claude Code 不读取上下文与价格字段，这些数据仅用于核对。",
    format: "json",
    content: formatJson({ env: { ANTHROPIC_MODEL: model.id } }),
  };
}

function createCodexSnippet(model: ModelCatalogEntry): ModelConfigSnippet {
  const lines = [`model = ${tomlString(model.id)}`];
  if ((model.limit.context ?? 0) > 0) {
    lines.push(`model_context_window = ${model.limit.context}`);
  }
  return {
    applicable: true,
    title: "Codex 模型字段",
    note: "合并到 config.toml 顶层；Provider 与接口地址仍沿用当前 model_provider 配置。",
    format: "toml",
    content: `${lines.join("\n")}\n`,
  };
}

function createPiSnippet(model: ModelCatalogEntry): ModelConfigSnippet {
  const input = model.modalities.input.filter(
    (modality): modality is "text" | "image" =>
      modality === "text" || modality === "image",
  );
  const value = {
    id: model.id,
    name: model.name,
    reasoning: model.reasoning,
    input: input.length > 0 ? input : ["text"],
    ...((model.limit.context ?? 0) > 0
      ? { contextWindow: model.limit.context }
      : {}),
    ...((model.limit.output ?? 0) > 0 ? { maxTokens: model.limit.output } : {}),
    ...(model.cost ? { cost: piCost(model.cost) } : {}),
  };
  return {
    applicable: true,
    title: "Pi 模型条目",
    note: "放入 models.json 对应 provider.models 数组；Provider 的 baseUrl、api 与 apiKey 需要单独配置。",
    format: "json",
    content: formatJson(value),
  };
}

function createZcodeSnippet(model: ModelCatalogEntry): ModelConfigSnippet {
  const metadata = {
    name: model.name,
    ...(model.family ? { family: model.family } : {}),
    ...(model.releaseDate ? { release_date: model.releaseDate } : {}),
    attachment: model.attachment,
    reasoning: model.reasoning,
    tool_call: model.toolCall,
    structured_output: model.structuredOutput,
    ...(model.temperature === undefined
      ? {}
      : { temperature: model.temperature }),
    limit: model.limit,
    modalities: model.modalities,
    ...(model.interleaved === undefined
      ? {}
      : { interleaved: model.interleaved }),
    ...(model.cost ? { cost: zcodeCost(model.cost) } : {}),
  };
  return {
    applicable: true,
    title: "ZCode Provider 模型条目",
    note: "把此键值放到当前 ZCode CLI/App provider.models 对象中；两套配置互不共享，需要分别粘贴。",
    format: "json",
    content: formatJson({ [model.id]: metadata }),
  };
}

function droidProvider(providerId: string): string {
  const knownProviders: Record<string, string> = {
    anthropic: "anthropic",
    openai: "openai",
    google: "google",
    xai: "xai",
    "amazon-bedrock": "bedrock-converse",
    bedrock: "bedrock-converse",
  };
  return knownProviders[providerId] ?? "generic-chat-completion-api";
}

function createDroidSnippet(model: ModelCatalogEntry): ModelConfigSnippet {
  const value = {
    model: model.id,
    displayName: model.name,
    provider: droidProvider(model.provider.id),
    baseUrl: model.provider.api ?? "<填写 API 根地址>",
    apiKey: "<填写 API Key>",
    ...((model.limit.context ?? 0) > 0
      ? { maxContextLimit: model.limit.context }
      : {}),
    ...((model.limit.output ?? 0) > 0
      ? { maxOutputTokens: model.limit.output }
      : {}),
    enableThinking: model.reasoning,
    noImageSupport: !model.modalities.input.includes("image"),
  };
  return {
    applicable: true,
    title: "Factory Droid customModels 条目",
    note: "追加到 settings.json 的 customModels 数组，并替换 baseUrl 与 apiKey 占位值；id 与 index 可由 Droid 自动生成。",
    format: "json",
    content: formatJson(value),
  };
}

function unsupportedSnippet(note: string): ModelConfigSnippet {
  return {
    applicable: false,
    title: "当前文件不接收模型元数据",
    note,
    format: "text",
  };
}

export function createModelConfigSnippet(
  model: ModelCatalogEntry,
  document: Pick<SettingsUiDocumentSummary, "id" | "tool"> | null,
): ModelConfigSnippet {
  if (!document) {
    return unsupportedSnippet("请先选择一个配置文件，再生成对应片段。");
  }

  if (document.tool === "claude") return createClaudeSnippet(model);
  if (document.id === "codex-user") return createCodexSnippet(model);
  if (document.id === "pi-user-models") return createPiSnippet(model);
  if (
    document.id === "zcode-cli-config" ||
    document.id === "zcode-app-config"
  ) {
    return createZcodeSnippet(model);
  }
  if (document.tool === "droid" && !document.id.endsWith("-mcp")) {
    return createDroidSnippet(model);
  }

  if (document.tool === "pi") {
    return unsupportedSnippet(
      "Pi 模型条目只应写入用户级 models.json，请先切换到“自定义模型”。",
    );
  }
  if (document.id === "zcode-app-settings") {
    return unsupportedSnippet(
      "setting.json 只保存桌面 App 偏好；模型数据应写入 App Provider 配置 config.json。",
    );
  }
  if (document.id.endsWith("-mcp")) {
    return unsupportedSnippet(
      "MCP 配置不包含模型条目，请切换到 Droid 设置文件。",
    );
  }
  return unsupportedSnippet(
    "当前文件没有可验证的模型字段映射，可先复制模型 ID。",
  );
}
