import type {
  SettingsUiCatalog,
  SettingsUiDocument,
  SettingsUiValidation,
} from "@/domain/types.ts";

interface ApiErrorPayload {
  error?: string;
  code?: string;
  document?: SettingsUiDocument;
  validation?: SettingsUiValidation;
}

export class SettingsUiApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly document?: SettingsUiDocument;
  readonly validation?: SettingsUiValidation;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.error ?? `Request failed with status ${status}`);
    this.name = "SettingsUiApiError";
    this.status = status;
    this.code = payload.code;
    this.document = payload.document;
    this.validation = payload.validation;
  }
}

async function apiRequest<T>(
  pathname: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");

  const response = await fetch(pathname, { ...init, headers });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new SettingsUiApiError(response.status, payload as ApiErrorPayload);
  }
  return payload as T;
}

export function fetchSettingsCatalog(
  signal?: AbortSignal,
): Promise<SettingsUiCatalog> {
  return apiRequest<SettingsUiCatalog>("/api/settings/catalog", { signal });
}

export function fetchSettingsDocument(
  id: string,
  signal?: AbortSignal,
): Promise<SettingsUiDocument> {
  return apiRequest<SettingsUiDocument>(
    `/api/settings/documents/${encodeURIComponent(id)}`,
    { signal },
  );
}

export function validateSettingsDocument(
  id: string,
  content: string,
  signal?: AbortSignal,
): Promise<SettingsUiValidation> {
  return apiRequest<{ validation: SettingsUiValidation }>(
    `/api/settings/documents/${encodeURIComponent(id)}/validate`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
      signal,
    },
  ).then((result) => result.validation);
}

export function saveSettingsDocument(
  id: string,
  content: string,
  revision: string | null,
): Promise<SettingsUiDocument> {
  return apiRequest<SettingsUiDocument>(
    `/api/settings/documents/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify({ content, revision }),
    },
  );
}
