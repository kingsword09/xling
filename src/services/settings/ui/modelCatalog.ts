import { z } from "zod";

import type {
  ModelCatalogCapability,
  ModelCatalogEntry,
  ModelCatalogModality,
  ModelCatalogPage,
  ModelCatalogPrice,
  ModelCatalogPriceTier,
  ModelCatalogProviderReference,
  ModelCatalogProviderSummary,
  ModelCatalogReasoningOption,
  ModelCatalogSort,
} from "@/domain/types.ts";
import { ModelCatalogError } from "@/utils/errors.ts";

export const MODELS_DEV_CATALOG_URL = "https://models.dev/api.json";

const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 80;
const STALE_RETRY_DELAY_MS = 60_000;

const ModalitySchema = z.enum(["text", "image", "audio", "video", "pdf"]);
const ReasoningOptionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("effort"),
    values: z.array(z.string().min(1)).optional(),
  }),
  z.object({ type: z.literal("toggle") }),
  z.object({
    type: z.literal("budget_tokens"),
    min: z.number().nonnegative().optional(),
    max: z.number().nonnegative().optional(),
  }),
]);
const LimitSchema = z
  .object({
    context: z.number().nonnegative().optional(),
    input: z.number().nonnegative().optional(),
    output: z.number().nonnegative().optional(),
  })
  .optional();
const ModalitiesSchema = z
  .object({
    input: z.array(ModalitySchema).optional(),
    output: z.array(ModalitySchema).optional(),
  })
  .optional();
const CostTierSchema = z
  .object({
    input: z.number().nonnegative().optional(),
    output: z.number().nonnegative().optional(),
    cache_read: z.number().nonnegative().optional(),
    cache_write: z.number().nonnegative().optional(),
    tier: z
      .object({
        type: z.string().optional(),
        size: z.number().nonnegative().optional(),
      })
      .optional(),
  })
  .passthrough();
const CostSchema = z
  .object({
    input: z.number().nonnegative().optional(),
    output: z.number().nonnegative().optional(),
    cache_read: z.number().nonnegative().optional(),
    cache_write: z.number().nonnegative().optional(),
    reasoning: z.number().nonnegative().optional(),
    input_audio: z.number().nonnegative().optional(),
    output_audio: z.number().nonnegative().optional(),
    tiers: z.array(CostTierSchema).optional(),
  })
  .passthrough();
const ModelSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    family: z.string().min(1).optional(),
    attachment: z.boolean().optional(),
    reasoning: z.boolean().optional(),
    reasoning_options: z.array(ReasoningOptionSchema).optional(),
    tool_call: z.boolean().optional(),
    structured_output: z.boolean().optional(),
    temperature: z.boolean().optional(),
    open_weights: z.boolean().optional(),
    knowledge: z.string().min(1).optional(),
    release_date: z.string().min(1).optional(),
    last_updated: z.string().min(1).optional(),
    status: z.string().min(1).optional(),
    modalities: ModalitiesSchema,
    limit: LimitSchema,
    cost: CostSchema.optional(),
    interleaved: z
      .union([
        z.boolean(),
        z.object({ field: z.string().min(1) }).passthrough(),
      ])
      .optional(),
  })
  .passthrough();
const ProviderSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    npm: z.string().min(1).optional(),
    api: z.string().min(1).optional(),
    doc: z.string().min(1).optional(),
    env: z.array(z.string().min(1)).optional(),
    models: z.record(z.string(), z.unknown()),
  })
  .passthrough();
const CatalogSchema = z.record(z.string(), z.unknown());

interface IndexedModel extends ModelCatalogEntry {
  searchText: string;
}

interface CachedCatalog {
  etag?: string;
  fetchedAt: number;
  providers: ModelCatalogProviderSummary[];
  models: IndexedModel[];
}

interface LoadedCatalog {
  catalog: CachedCatalog;
  stale: boolean;
}

export interface ModelCatalogQuery {
  query?: string;
  provider?: string;
  capabilities?: ModelCatalogCapability[];
  sort?: ModelCatalogSort;
  page?: number;
  pageSize?: number;
  refresh?: boolean;
}

export type ModelCatalogFetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface ModelCatalogServiceOptions {
  fetcher?: ModelCatalogFetcher;
  now?: () => number;
  sourceUrl?: string;
  cacheTtlMs?: number;
  timeoutMs?: number;
}

function normalizePriceTier(
  tier: z.infer<typeof CostTierSchema>,
): ModelCatalogPriceTier {
  return {
    ...(tier.input === undefined ? {} : { input: tier.input }),
    ...(tier.output === undefined ? {} : { output: tier.output }),
    ...(tier.cache_read === undefined ? {} : { cacheRead: tier.cache_read }),
    ...(tier.cache_write === undefined ? {} : { cacheWrite: tier.cache_write }),
    ...(tier.tier?.type === "context" && tier.tier.size !== undefined
      ? { inputTokensAbove: tier.tier.size }
      : {}),
  };
}

function normalizePrice(cost: z.infer<typeof CostSchema>): ModelCatalogPrice {
  return {
    ...(cost.input === undefined ? {} : { input: cost.input }),
    ...(cost.output === undefined ? {} : { output: cost.output }),
    ...(cost.cache_read === undefined ? {} : { cacheRead: cost.cache_read }),
    ...(cost.cache_write === undefined ? {} : { cacheWrite: cost.cache_write }),
    ...(cost.reasoning === undefined ? {} : { reasoning: cost.reasoning }),
    ...(cost.input_audio === undefined ? {} : { inputAudio: cost.input_audio }),
    ...(cost.output_audio === undefined
      ? {}
      : { outputAudio: cost.output_audio }),
    ...(cost.tiers?.length
      ? { tiers: cost.tiers.map(normalizePriceTier) }
      : {}),
  };
}

function normalizeReasoningOptions(
  options: z.infer<typeof ReasoningOptionSchema>[] | undefined,
): ModelCatalogReasoningOption[] {
  return (options ?? []).map((option) => ({
    type: option.type,
    ...(option.type === "effort" && option.values
      ? { values: option.values }
      : {}),
    ...(option.type === "budget_tokens" && option.min !== undefined
      ? { min: option.min }
      : {}),
    ...(option.type === "budget_tokens" && option.max !== undefined
      ? { max: option.max }
      : {}),
  }));
}

function normalizeProvider(
  providerKey: string,
  provider: z.infer<typeof ProviderSchema>,
): ModelCatalogProviderReference {
  const id = provider.id ?? providerKey;
  const safeApi = safeHttpUrl(provider.api);
  const safeDoc = safeHttpUrl(provider.doc);
  return {
    id,
    name: provider.name ?? id,
    ...(provider.npm ? { npm: provider.npm } : {}),
    ...(safeApi ? { api: safeApi } : {}),
    ...(safeDoc ? { doc: safeDoc } : {}),
    env: provider.env ?? [],
  };
}

function safeHttpUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizeModel(
  provider: ModelCatalogProviderReference,
  rawModel: z.infer<typeof ModelSchema>,
): IndexedModel {
  const modalities = {
    input: (rawModel.modalities?.input ?? ["text"]) as ModelCatalogModality[],
    output: (rawModel.modalities?.output ?? ["text"]) as ModelCatalogModality[],
  };
  const entry: ModelCatalogEntry = {
    key: `${provider.id}/${rawModel.id}`,
    id: rawModel.id,
    name: rawModel.name ?? rawModel.id,
    description: rawModel.description ?? "",
    ...(rawModel.family ? { family: rawModel.family } : {}),
    provider,
    attachment: rawModel.attachment ?? false,
    reasoning: rawModel.reasoning ?? false,
    reasoningOptions: normalizeReasoningOptions(rawModel.reasoning_options),
    toolCall: rawModel.tool_call ?? false,
    structuredOutput: rawModel.structured_output ?? false,
    ...(rawModel.temperature === undefined
      ? {}
      : { temperature: rawModel.temperature }),
    openWeights: rawModel.open_weights ?? false,
    ...(rawModel.knowledge ? { knowledge: rawModel.knowledge } : {}),
    ...(rawModel.release_date ? { releaseDate: rawModel.release_date } : {}),
    ...(rawModel.last_updated ? { lastUpdated: rawModel.last_updated } : {}),
    ...(rawModel.status ? { status: rawModel.status } : {}),
    modalities,
    limit: rawModel.limit ?? {},
    ...(rawModel.cost ? { cost: normalizePrice(rawModel.cost) } : {}),
    ...(rawModel.interleaved === undefined
      ? {}
      : { interleaved: rawModel.interleaved }),
  };
  return {
    ...entry,
    searchText: [
      entry.key,
      entry.id,
      entry.name,
      entry.description,
      entry.family,
      provider.id,
      provider.name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase(),
  };
}

function normalizeCatalog(payload: unknown, fetchedAt: number): CachedCatalog {
  const parsedCatalog = CatalogSchema.safeParse(payload);
  if (!parsedCatalog.success) {
    throw new ModelCatalogError("models.dev 返回了无法识别的数据结构。");
  }

  const providers: ModelCatalogProviderSummary[] = [];
  const models: IndexedModel[] = [];

  for (const [providerKey, rawProvider] of Object.entries(parsedCatalog.data)) {
    const parsedProvider = ProviderSchema.safeParse(rawProvider);
    if (!parsedProvider.success) continue;
    const provider = normalizeProvider(providerKey, parsedProvider.data);
    let modelCount = 0;

    for (const rawModel of Object.values(parsedProvider.data.models)) {
      const parsedModel = ModelSchema.safeParse(rawModel);
      if (!parsedModel.success) continue;
      models.push(normalizeModel(provider, parsedModel.data));
      modelCount += 1;
    }

    if (modelCount > 0) providers.push({ ...provider, modelCount });
  }

  if (models.length === 0) {
    throw new ModelCatalogError("models.dev 目录中没有可用模型。");
  }

  providers.sort((left, right) => left.name.localeCompare(right.name, "en"));
  return { fetchedAt, providers, models };
}

function supportsCapability(
  model: ModelCatalogEntry,
  capability: ModelCatalogCapability,
): boolean {
  switch (capability) {
    case "reasoning":
      return model.reasoning;
    case "tool-call":
      return model.toolCall;
    case "structured-output":
      return model.structuredOutput;
    case "image-input":
      return model.modalities.input.includes("image");
    case "open-weights":
      return model.openWeights;
  }
}

function searchScore(model: ModelCatalogEntry, query: string): number {
  const id = model.id.toLocaleLowerCase();
  const key = model.key.toLocaleLowerCase();
  const name = model.name.toLocaleLowerCase();
  const variants = [
    query,
    query.replace(/\s+/g, "-"),
    query.replace(/\s+/g, "/"),
  ];
  let score = 0;
  for (const variant of variants) {
    if (key === variant) score = Math.max(score, 120);
    if (id === variant) score = Math.max(score, 115);
    if (name === variant) score = Math.max(score, 110);
    if (id.startsWith(variant)) score = Math.max(score, 90);
    if (name.startsWith(variant)) score = Math.max(score, 85);
    if (key.startsWith(variant)) score = Math.max(score, 80);
    if (id.includes(variant)) score = Math.max(score, 65);
    if (name.includes(variant)) score = Math.max(score, 60);
  }
  return score;
}

function compareModels(
  left: ModelCatalogEntry,
  right: ModelCatalogEntry,
  sort: ModelCatalogSort,
  query: string,
): number {
  if (query) {
    const scoreDifference =
      searchScore(right, query) - searchScore(left, query);
    if (scoreDifference !== 0) return scoreDifference;
  }

  if (sort === "context") {
    const difference = (right.limit.context ?? 0) - (left.limit.context ?? 0);
    if (difference !== 0) return difference;
  } else if (sort === "updated") {
    const difference = (right.lastUpdated ?? "").localeCompare(
      left.lastUpdated ?? "",
    );
    if (difference !== 0) return difference;
  }

  const providerDifference = left.provider.name.localeCompare(
    right.provider.name,
    "en",
  );
  if (providerDifference !== 0) return providerDifference;
  return left.name.localeCompare(right.name, "en");
}

export class ModelCatalogService {
  readonly #fetcher: ModelCatalogFetcher;
  readonly #now: () => number;
  readonly #sourceUrl: string;
  readonly #cacheTtlMs: number;
  readonly #timeoutMs: number;
  #cache?: CachedCatalog;
  #inflight?: Promise<LoadedCatalog>;
  #retryAfter = 0;

  constructor(options: ModelCatalogServiceOptions = {}) {
    this.#fetcher = options.fetcher ?? fetch;
    this.#now = options.now ?? Date.now;
    this.#sourceUrl = options.sourceUrl ?? MODELS_DEV_CATALOG_URL;
    this.#cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async query(options: ModelCatalogQuery = {}): Promise<ModelCatalogPage> {
    const loaded = await this.#load(options.refresh ?? false);
    const query = options.query?.trim().toLocaleLowerCase() ?? "";
    const terms = query.split(/\s+/).filter(Boolean);
    const provider = options.provider?.trim() ?? "";
    const capabilities = options.capabilities ?? [];
    const sort = options.sort ?? "updated";
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.floor(options.pageSize ?? DEFAULT_PAGE_SIZE)),
    );

    const filtered = loaded.catalog.models.filter((model) => {
      if (provider && model.provider.id !== provider) return false;
      if (terms.some((term) => !model.searchText.includes(term))) return false;
      return capabilities.every((capability) =>
        supportsCapability(model, capability),
      );
    });
    filtered.sort((left, right) => compareModels(left, right, sort, query));

    const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    const resolvedPage = Math.min(page, pageCount);
    const offset = (resolvedPage - 1) * pageSize;
    const models = filtered.slice(offset, offset + pageSize).map((model) => {
      const { searchText: _searchText, ...entry } = model;
      return entry;
    });

    return {
      source: {
        name: "models.dev",
        url: this.#sourceUrl,
        fetchedAt: new Date(loaded.catalog.fetchedAt).toISOString(),
        stale: loaded.stale,
      },
      providers: loaded.catalog.providers,
      models,
      total: filtered.length,
      catalogModelCount: loaded.catalog.models.length,
      catalogProviderCount: loaded.catalog.providers.length,
      page: resolvedPage,
      pageSize,
      pageCount,
    };
  }

  async #load(refresh: boolean): Promise<LoadedCatalog> {
    const now = this.#now();
    if (
      this.#cache &&
      !refresh &&
      now - this.#cache.fetchedAt < this.#cacheTtlMs
    ) {
      return { catalog: this.#cache, stale: false };
    }
    if (this.#cache && !refresh && now < this.#retryAfter) {
      return { catalog: this.#cache, stale: true };
    }
    if (this.#inflight) return this.#inflight;

    this.#inflight = this.#fetchCatalog(now).finally(() => {
      this.#inflight = undefined;
    });
    return this.#inflight;
  }

  async #fetchCatalog(now: number): Promise<LoadedCatalog> {
    const headers = new Headers({ Accept: "application/json" });
    if (this.#cache?.etag) headers.set("If-None-Match", this.#cache.etag);

    try {
      const response = await this.#fetcher(this.#sourceUrl, {
        headers,
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
      if (response.status === 304 && this.#cache) {
        this.#cache = { ...this.#cache, fetchedAt: now };
        this.#retryAfter = 0;
        return { catalog: this.#cache, stale: false };
      }
      if (!response.ok) {
        throw new ModelCatalogError(
          `models.dev 请求失败（HTTP ${response.status}）。`,
        );
      }

      const catalog = normalizeCatalog(await response.json(), now);
      const etag = response.headers.get("etag")?.trim();
      this.#cache = etag ? { ...catalog, etag } : catalog;
      this.#retryAfter = 0;
      return { catalog: this.#cache, stale: false };
    } catch (error) {
      if (this.#cache) {
        this.#retryAfter = now + STALE_RETRY_DELAY_MS;
        return { catalog: this.#cache, stale: true };
      }
      if (error instanceof ModelCatalogError) throw error;
      throw new ModelCatalogError(
        `无法加载 models.dev 模型目录：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
