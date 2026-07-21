import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

import type { SettingsUiDocument } from "@/domain/types.ts";
import { InvalidPayloadError, ModelCatalogError } from "@/utils/errors.ts";
import { ModelCatalogService } from "./modelCatalog.ts";
import { SettingsUiStore, type SettingsUiStoreOptions } from "./store.ts";

const API_PREFIX = "/api/settings";
const TOKEN_HEADER = "x-xling-settings-token";
const TOKEN_COOKIE = "xling_settings_token";
const MAX_BODY_BYTES = 2 * 1024 * 1024 + 16 * 1024;
export const DEFAULT_SETTINGS_UI_PORT = 3456;

const SavePayloadSchema = z.object({
  content: z.string(),
  revision: z.string().nullable(),
});

const ValidatePayloadSchema = z.object({
  content: z.string(),
});

const ModelCatalogQuerySchema = z.object({
  query: z.string().trim().max(160),
  provider: z.string().trim().max(160),
  page: z.coerce.number().int().positive().max(100_000),
  pageSize: z.coerce.number().int().positive().max(80),
  sort: z.enum(["updated", "name", "context"]),
  capabilities: z.array(
    z.enum([
      "reasoning",
      "tool-call",
      "structured-output",
      "image-input",
      "open-weights",
    ]),
  ),
  refresh: z.boolean(),
});

export interface SettingsUiServerOptions extends SettingsUiStoreOptions {
  host?: string;
  port?: number;
  token: string;
  uiDirectory?: string;
  modelCatalogService?: ModelCatalogService;
}

export interface SettingsUiServerContext {
  server: http.Server;
  host: string;
  port: number;
  token: string;
}

function isAddressInUseError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "EADDRINUSE";
}

function jsonHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}

function sendJson(
  response: http.ServerResponse,
  status: number,
  payload: unknown,
): void {
  response.writeHead(status, jsonHeaders());
  response.end(JSON.stringify(payload));
}

function sendText(
  response: http.ServerResponse,
  status: number,
  content: string,
  contentType = "text/plain; charset=utf-8",
): void {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(content);
}

function readCookieToken(cookieHeader?: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== TOKEN_COOKIE) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function readBody(request: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = "";
    let exceeded = false;

    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > MAX_BODY_BYTES) {
        if (!exceeded) {
          exceeded = true;
          reject(new InvalidPayloadError("请求体不能超过 2 MiB。"));
        }
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      if (exceeded) return;
      if (!body.trim()) {
        reject(new InvalidPayloadError("请求体不能为空。"));
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new InvalidPayloadError("请求体必须是合法 JSON。"));
      }
    });
    request.on("error", reject);
  });
}

function documentPayload(document: SettingsUiDocument): SettingsUiDocument {
  return document;
}

function resolveUiDirectory(explicit?: string): string | undefined {
  const candidates = [
    explicit,
    path.resolve(process.cwd(), "dist", "ui"),
    typeof __dirname === "string"
      ? path.resolve(__dirname, "../../../ui")
      : undefined,
  ].filter((value): value is string => Boolean(value));

  return candidates.find((candidate) =>
    fs.existsSync(path.join(candidate, "index.html")),
  );
}

function contentTypeFor(extension: string): string {
  switch (extension.toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".woff":
      return "font/woff";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

function assetPathFor(
  uiDirectory: string,
  pathname: string,
): string | undefined {
  const decoded = decodeURIComponent(pathname);
  const isDocumentRoute =
    decoded === "/" ||
    decoded === "/settings" ||
    decoded.startsWith("/settings/");
  const relative = isDocumentRoute ? "index.html" : decoded.replace(/^\/+/, "");
  const resolved = path.resolve(uiDirectory, relative);
  const root = path.resolve(uiDirectory) + path.sep;
  if (
    resolved !== path.resolve(uiDirectory, "index.html") &&
    !resolved.startsWith(root)
  ) {
    return undefined;
  }
  return resolved;
}

async function serveAsset(
  response: http.ServerResponse,
  uiDirectory: string | undefined,
  pathname: string,
): Promise<void> {
  if (!uiDirectory) {
    sendText(
      response,
      404,
      "UI assets are missing. Run `bun run build` before opening settings UI.",
    );
    return;
  }

  let assetPath: string | undefined;
  try {
    assetPath = assetPathFor(uiDirectory, pathname);
  } catch {
    sendText(response, 400, "Invalid asset path.");
    return;
  }
  if (
    !assetPath ||
    !fs.existsSync(assetPath) ||
    !fs.statSync(assetPath).isFile()
  ) {
    sendText(response, 404, "Not Found");
    return;
  }

  response.writeHead(200, {
    "Content-Type": contentTypeFor(path.extname(assetPath)),
    "Cache-Control": assetPath.endsWith("index.html")
      ? "no-cache"
      : "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (response.req?.method === "HEAD") {
    response.end();
    return;
  }
  fs.createReadStream(assetPath).pipe(response);
}

function extractDocumentId(pathname: string): {
  id: string;
  action?: "validate";
} | null {
  const match = pathname.match(
    /^\/api\/settings\/documents\/([^/]+)(?:\/(validate))?$/,
  );
  if (!match) return null;
  try {
    return {
      id: decodeURIComponent(match[1]),
      ...(match[2] ? { action: "validate" as const } : {}),
    };
  } catch {
    return null;
  }
}

export async function createSettingsUiServer(
  options: SettingsUiServerOptions,
): Promise<SettingsUiServerContext> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? DEFAULT_SETTINGS_UI_PORT;
  const store = new SettingsUiStore(options);
  const modelCatalogService =
    options.modelCatalogService ?? new ModelCatalogService();
  const uiDirectory = resolveUiDirectory(options.uiDirectory);

  const handleRequest = async (
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> => {
    const requestUrl = new URL(
      request.url ?? "/",
      `http://${host}:${requestedPort}`,
    );
    const pathname = requestUrl.pathname;

    if (
      pathname === "/settings" &&
      request.method === "GET" &&
      requestUrl.searchParams.has("token")
    ) {
      const queryToken = requestUrl.searchParams.get("token");
      if (queryToken !== options.token) {
        sendText(response, 401, "Invalid settings workspace token.");
        return;
      }
      response.writeHead(302, {
        Location: "/settings",
        "Set-Cookie": `${TOKEN_COOKIE}=${encodeURIComponent(options.token)}; Path=${API_PREFIX}; HttpOnly; SameSite=Strict`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      response.end();
      return;
    }

    if (pathname.startsWith(API_PREFIX)) {
      const providedToken = request.headers[TOKEN_HEADER];
      const cookieToken = readCookieToken(request.headers.cookie);
      if (providedToken !== options.token && cookieToken !== options.token) {
        sendJson(response, 401, {
          error: "未授权的配置工作台请求。",
          code: "UNAUTHORIZED",
        });
        return;
      }

      if (pathname === `${API_PREFIX}/catalog` && request.method === "GET") {
        sendJson(response, 200, store.getCatalog());
        return;
      }

      if (pathname === `${API_PREFIX}/models` && request.method === "GET") {
        const parsed = ModelCatalogQuerySchema.safeParse({
          query: requestUrl.searchParams.get("q") ?? "",
          provider: requestUrl.searchParams.get("provider") ?? "",
          page: requestUrl.searchParams.get("page") ?? "1",
          pageSize: requestUrl.searchParams.get("limit") ?? "40",
          sort: requestUrl.searchParams.get("sort") ?? "updated",
          capabilities: requestUrl.searchParams.getAll("capability"),
          refresh: ["1", "true"].includes(
            requestUrl.searchParams.get("refresh") ?? "",
          ),
        });
        if (!parsed.success) {
          sendJson(response, 400, {
            error: "模型目录查询参数不正确。",
            code: "INVALID_MODEL_QUERY",
          });
          return;
        }

        try {
          sendJson(response, 200, await modelCatalogService.query(parsed.data));
        } catch (error) {
          const message =
            error instanceof ModelCatalogError
              ? error.message
              : "模型目录暂时不可用。";
          sendJson(response, 502, {
            error: message,
            code: "MODEL_CATALOG_UNAVAILABLE",
          });
        }
        return;
      }

      const documentRequest = extractDocumentId(pathname);
      if (documentRequest) {
        const definition = store.getDocumentDefinition(documentRequest.id);
        if (!definition) {
          sendJson(response, 404, {
            error: "配置文件不在允许的白名单内。",
            code: "DOCUMENT_NOT_FOUND",
          });
          return;
        }

        if (
          documentRequest.action === "validate" &&
          request.method === "POST"
        ) {
          const parsed = ValidatePayloadSchema.safeParse(
            await readBody(request),
          );
          if (!parsed.success) {
            sendJson(response, 400, {
              error: "校验请求格式不正确。",
              code: "INVALID_PAYLOAD",
            });
            return;
          }
          const current = store.readDocument(documentRequest.id);
          if (!current) {
            sendJson(response, 404, {
              error: "配置文件不存在。",
              code: "DOCUMENT_NOT_FOUND",
            });
            return;
          }
          const validation = store.validateContent(
            documentRequest.id,
            parsed.data.content,
          );
          sendJson(response, 200, { validation });
          return;
        }

        if (request.method === "GET") {
          const document = store.readDocument(documentRequest.id);
          if (!document) {
            sendJson(response, 404, {
              error: "配置文件不存在。",
              code: "DOCUMENT_NOT_FOUND",
            });
            return;
          }
          sendJson(response, 200, documentPayload(document));
          return;
        }

        if (request.method === "PUT") {
          const parsed = SavePayloadSchema.safeParse(await readBody(request));
          if (!parsed.success) {
            sendJson(response, 400, {
              error: "保存请求必须包含 content 与 revision。",
              code: "INVALID_PAYLOAD",
            });
            return;
          }
          const result = await store.saveDocument(
            documentRequest.id,
            parsed.data.content,
            parsed.data.revision,
          );
          if (result.status === "invalid") {
            sendJson(response, 422, {
              error: "配置文件语法校验失败。",
              code: "INVALID_CONFIG",
              validation: result.validation,
            });
            return;
          }
          if (result.status === "conflict") {
            sendJson(response, 409, {
              error: "文件已经在其他地方发生变化，请先重新载入。",
              code: "REVISION_CONFLICT",
              document: result.document,
            });
            return;
          }
          sendJson(response, 200, result.document);
          return;
        }
      }

      sendJson(response, 404, { error: "Not Found" });
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendText(response, 405, "Method Not Allowed");
      return;
    }
    await serveAsset(response, uiDirectory, pathname);
  };

  const server = http.createServer((request, response) => {
    void handleRequest(request, response).catch((error: unknown) => {
      if (response.headersSent) {
        response.end();
        return;
      }
      const isPayloadError = error instanceof InvalidPayloadError;
      const message =
        error instanceof Error ? error.message : "Internal server error";
      sendJson(response, isPayloadError ? 400 : 500, {
        error: message,
        code: isPayloadError ? "INVALID_PAYLOAD" : "INTERNAL_ERROR",
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(requestedPort, host);
  });

  const address = server.address();
  const port =
    typeof address === "object" && address ? address.port : requestedPort;
  return { server, host, port, token: options.token };
}

/**
 * Try consecutive ports when the preferred port is already in use.
 * Port 0 is passed directly to the OS for automatic allocation.
 */
export async function createSettingsUiServerWithFallback(
  options: SettingsUiServerOptions,
  maxAttempts = 10,
): Promise<SettingsUiServerContext> {
  const preferredPort = options.port ?? DEFAULT_SETTINGS_UI_PORT;
  const attempts = preferredPort === 0 ? 1 : Math.max(1, maxAttempts);
  let lastError: unknown;

  for (let offset = 0; offset < attempts; offset += 1) {
    const port = preferredPort + offset;
    if (port > 65535) break;
    try {
      return await createSettingsUiServer({ ...options, port });
    } catch (error) {
      if (!isAddressInUseError(error)) throw error;
      lastError = error;
    }
  }

  throw lastError ?? new Error("No available port found for settings UI.");
}

export { TOKEN_HEADER };
