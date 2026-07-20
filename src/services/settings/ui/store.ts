import { createHash } from "node:crypto";
import fs from "node:fs";

import * as toml from "smol-toml";
import type {
  SettingsUiCatalog,
  SettingsUiDocument,
  SettingsUiDocumentSummary,
  SettingsUiValidation,
  SettingsUiValidationError,
} from "@/domain/types.ts";
import * as fsStore from "@/services/settings/fsStore.ts";
import { ValidationError } from "@/utils/errors.ts";
import {
  resolveSettingsUiCatalog,
  type ResolvedSettingsUiCatalog,
  type SettingsUiDocumentDefinition,
  type SettingsUiPathContext,
} from "./catalog.ts";
import { formatSettingsUiContent } from "./formatter.ts";

const MISSING_REVISION: string | null = null;
const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

export interface SettingsUiStoreOptions extends SettingsUiPathContext {
  catalog?: ResolvedSettingsUiCatalog;
}

export interface SettingsUiSaveResult {
  status: "saved" | "conflict" | "invalid";
  document?: SettingsUiDocument;
  validation?: SettingsUiValidation;
}

function revisionOf(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function parseJsonLocation(
  content: string,
  error: unknown,
): Pick<SettingsUiValidationError, "line" | "column"> {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/position\s+(\d+)/i);
  if (!match) return {};

  const position = Number(match[1]);
  if (!Number.isInteger(position)) return {};
  const before = content.slice(0, position);
  const line = before.split("\n").length;
  const lastBreak = before.lastIndexOf("\n");
  return { line, column: position - lastBreak };
}

function parseTomlLocation(
  error: unknown,
): Pick<SettingsUiValidationError, "line" | "column"> {
  const message = error instanceof Error ? error.message : String(error);
  const line = message.match(/line\s+(\d+)/i)?.[1];
  const column = message.match(/column\s+(\d+)/i)?.[1];
  return {
    ...(line ? { line: Number(line) } : {}),
    ...(column ? { column: Number(column) } : {}),
  };
}

export function validateSettingsUiContent(
  format: SettingsUiDocumentDefinition["format"],
  content: string,
): SettingsUiValidation {
  if (Buffer.byteLength(content, "utf8") > MAX_DOCUMENT_BYTES) {
    return {
      valid: false,
      error: { message: "配置文件不能超过 2 MiB。" },
    };
  }

  if (format === "toml") {
    try {
      toml.parse(content);
      return { valid: true };
    } catch (error) {
      return {
        valid: false,
        error: {
          message: error instanceof Error ? error.message : String(error),
          ...parseTomlLocation(error),
        },
      };
    }
  }

  try {
    const value: unknown = JSON.parse(content);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return {
        valid: false,
        error: { message: "JSON 根节点必须是对象。" },
      };
    }
    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      error: {
        message: error instanceof Error ? error.message : String(error),
        ...parseJsonLocation(content, error),
      },
    };
  }
}

function summaryFromDefinition(
  definition: SettingsUiDocumentDefinition,
): SettingsUiDocumentSummary {
  let info: fs.Stats | undefined;
  try {
    info = fs.statSync(definition.path);
  } catch {
    info = undefined;
  }

  return {
    id: definition.id,
    tool: definition.tool,
    label: definition.label,
    description: definition.description,
    format: definition.format,
    source: definition.source,
    path: definition.path,
    displayPath: definition.displayPath,
    exists: Boolean(info?.isFile()),
    sensitive: definition.sensitive,
    ...(info?.isFile()
      ? {
          size: info.size,
          lastModified: info.mtime.toISOString(),
        }
      : {}),
  };
}

export class SettingsUiStore {
  readonly #catalog: ResolvedSettingsUiCatalog;

  constructor(options: SettingsUiStoreOptions = {}) {
    this.#catalog = options.catalog ?? resolveSettingsUiCatalog(options);
  }

  getCatalog(): SettingsUiCatalog {
    const tools = this.#catalog.tools.map((tool) => ({
      ...tool,
      documents: this.#catalog.documents
        .filter((document) => document.tool === tool.id)
        .map(summaryFromDefinition),
    }));

    return {
      tools,
      cwd: this.#catalog.cwd,
      platform: this.#catalog.platform,
    };
  }

  getDocumentDefinition(id: string): SettingsUiDocumentDefinition | undefined {
    return this.#catalog.documents.find((document) => document.id === id);
  }

  readDocument(id: string): SettingsUiDocument | undefined {
    const definition = this.getDocumentDefinition(id);
    if (!definition) return undefined;

    let content = definition.initialContent;
    let exists = false;
    let revision: string | null = MISSING_REVISION;
    try {
      content = fs.readFileSync(definition.path, "utf8");
      exists = true;
      revision = revisionOf(content);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw error;
      // A missing file is editable: saving it creates the parent directory.
    }

    const summary = summaryFromDefinition(definition);
    return {
      ...summary,
      exists,
      content,
      revision,
      validation: validateSettingsUiContent(definition.format, content),
    };
  }

  validateContent(id: string, content: string): SettingsUiValidation {
    const definition = this.getDocumentDefinition(id);
    if (!definition) {
      return {
        valid: false,
        error: { message: "配置文件不在允许的白名单内。" },
      };
    }
    return validateSettingsUiContent(definition.format, content);
  }

  async saveDocument(
    id: string,
    content: string,
    expectedRevision: string | null,
  ): Promise<SettingsUiSaveResult> {
    const definition = this.getDocumentDefinition(id);
    if (!definition) return { status: "conflict" };

    const current = this.readDocument(id);
    if (!current || current.revision !== expectedRevision) {
      return { status: "conflict", document: current };
    }

    const validation = validateSettingsUiContent(definition.format, content);
    if (!validation.valid) return { status: "invalid", validation };

    let formattedContent: string;
    try {
      formattedContent = await formatSettingsUiContent(
        definition.format,
        content,
      );
    } catch (error) {
      throw new ValidationError(
        `无法自动格式化 ${definition.displayPath}：${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const formattedValidation = validateSettingsUiContent(
      definition.format,
      formattedContent,
    );
    if (!formattedValidation.valid) {
      return { status: "invalid", validation: formattedValidation };
    }

    fsStore.writeTextFile(definition.path, formattedContent, true);
    return {
      status: "saved",
      document: this.readDocument(id) ?? undefined,
    };
  }
}
