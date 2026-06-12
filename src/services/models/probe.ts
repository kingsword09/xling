/**
 * Model probe service
 * Queries an OpenAI-compatible provider's `/v1/models` endpoint to discover
 * which models a channel exposes. Pure logic, no config side effects.
 */

import { ModelProbeError } from "@/utils/errors.ts";

/**
 * A single model entry returned by the probe
 */
export interface ProbedModel {
  id: string;
  /** Owner/organization, when the provider reports it */
  ownedBy?: string;
  /** Creation timestamp (unix seconds), when the provider reports it */
  created?: number;
}

/**
 * Result of probing a provider for its available models
 */
export interface ProbeResult {
  /** The fully-resolved endpoint that was queried */
  endpoint: string;
  /** Models sorted by id */
  models: ProbedModel[];
  /** Raw response body, preserved for `--json` output */
  raw: unknown;
}

export interface ProbeOptions {
  baseUrl: string;
  apiKey?: string;
  /** Extra headers to merge into the request */
  headers?: Record<string, string>;
  /** Request timeout in milliseconds (default: 30000) */
  timeoutMs?: number;
  /** Injectable fetch for testing */
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Resolve a user-provided URL into a `/models` endpoint.
 *
 * Smart completion rules:
 * - If the URL already targets a models listing (ends with `/models`), use it.
 * - If it ends with a version segment (e.g. `/v1`), append `/models`.
 * - Otherwise append `/v1/models`.
 *
 * Query strings and trailing slashes are normalized away before matching.
 */
export function resolveModelsEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ModelProbeError("Base URL cannot be empty.");
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ModelProbeError(
      `Invalid URL: "${rawUrl}". Include the scheme, e.g. https://api.example.com/v1`,
    );
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ModelProbeError(
      `Unsupported URL scheme "${url.protocol}". Use http or https.`,
    );
  }

  // Normalize the path: drop trailing slashes for matching.
  const path = url.pathname.replace(/\/+$/, "");
  const segments = path.split("/").filter(Boolean);
  const last = segments[segments.length - 1];

  let resolvedPath: string;
  if (last === "models") {
    resolvedPath = path;
  } else if (last && /^v\d+$/.test(last)) {
    resolvedPath = `${path}/models`;
  } else {
    resolvedPath = `${path}/v1/models`;
  }

  return `${url.origin}${resolvedPath}`;
}

/**
 * Parse a raw `/v1/models` response body into a sorted list of models.
 * Tolerates both the standard `{ data: [...] }` shape and bare arrays.
 */
export function parseModelsResponse(body: unknown): ProbedModel[] {
  const list = extractModelArray(body);

  const models: ProbedModel[] = [];
  for (const entry of list) {
    const id = extractModelId(entry);
    if (!id) continue;

    const model: ProbedModel = { id };
    if (typeof entry === "object" && entry !== null) {
      const record = entry as Record<string, unknown>;
      if (typeof record.owned_by === "string") {
        model.ownedBy = record.owned_by;
      }
      if (typeof record.created === "number") {
        model.created = record.created;
      }
    }
    models.push(model);
  }

  return models.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Probe a provider for the models it exposes.
 */
export async function probeModels(options: ProbeOptions): Promise<ProbeResult> {
  const endpoint = resolveModelsEndpoint(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...options.headers,
  };
  if (options.apiKey) {
    headers.Authorization = `Bearer ${options.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ModelProbeError(
        `Request to ${endpoint} timed out after ${timeoutMs}ms.`,
      );
    }
    throw new ModelProbeError(
      `Failed to reach ${endpoint}: ${(error as Error).message}`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = await safeReadBody(response);
    throw new ModelProbeError(
      `Provider returned ${response.status} ${response.statusText} for ${endpoint}.` +
        (detail ? `\n${detail}` : ""),
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ModelProbeError(
      `Provider response from ${endpoint} was not valid JSON.`,
    );
  }

  const models = parseModelsResponse(body);
  if (models.length === 0) {
    throw new ModelProbeError(
      `No models found in the response from ${endpoint}. ` +
        `The provider may not implement the /v1/models endpoint.`,
    );
  }

  return { endpoint, models, raw: body };
}

function extractModelArray(body: unknown): unknown[] {
  if (Array.isArray(body)) {
    return body;
  }
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      return record.data;
    }
    if (Array.isArray(record.models)) {
      return record.models;
    }
  }
  return [];
}

function extractModelId(entry: unknown): string | undefined {
  if (typeof entry === "string") {
    return entry.trim() || undefined;
  }
  if (typeof entry === "object" && entry !== null) {
    const record = entry as Record<string, unknown>;
    const candidate = record.id ?? record.name ?? record.model;
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return undefined;
}

async function safeReadBody(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    const trimmed = text.trim();
    if (!trimmed) return undefined;
    // Cap the detail length so error messages stay readable.
    return trimmed.length > 500 ? `${trimmed.slice(0, 500)}…` : trimmed;
  } catch {
    return undefined;
  }
}
