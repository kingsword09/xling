/**
 * Core type definitions
 */

export type ToolId = "claude" | "codex" | "gemini" | "xling";
export type Scope = "user" | "project" | "local" | "system";
export type SettingAction = "list" | "edit" | "switch-profile" | "inspect";
export type OutputFormat = "json" | "table";

export type ConfigValue =
  | string
  | number
  | boolean
  | null
  | Date
  | ConfigValue[]
  | ConfigObject;

export interface ConfigObject {
  [key: string]: ConfigValue;
}

export interface CodexProviderInput {
  id: string;
  name: string;
  base_url: string;
  experimental_bearer_token: string;
}

export interface EditOptions {
  name?: string;
  ide?: string;
  provider?: CodexProviderInput;
}

export interface SwitchOptions {
  preview?: boolean;
  backup?: boolean;
}

export interface SettingsFileEntry {
  filename: string;
  variant: string;
  path: string;
  scope: Scope;
  active: boolean;
  exists: boolean;
  size?: number;
  lastModified?: Date;
}

export type SettingsListData =
  | {
      type: "entries";
      entries: ConfigObject;
      filePath: string;
    }
  | {
      type: "files";
      files: SettingsFileEntry[];
    };

/**
 * Input payload for settings operations
 */
export interface SettingsPayload {
  tool: ToolId;
  scope: Scope;
  action: SettingAction;
  profile?: string;
  name?: string;
  ide?: string;
  provider?: CodexProviderInput;
  format?: OutputFormat;
  switchOptions?: SwitchOptions;
}

/**
 * Result returned by settings operations
 */
export interface SettingsResult<
  TData = ConfigValue | ConfigObject | SettingsListData | InspectResult,
> {
  success: boolean;
  data?: TData;
  message?: string;
  filePath?: string;
  diff?: string;
  preview?: boolean;
}

/**
 * Inspect command result
 */
export interface InspectResult {
  path: string;
  exists: boolean;
  content?: string;
  size?: number;
  lastModified?: Date;
}

/**
 * Browser configuration workspace types.
 *
 * These intentionally live beside the domain types instead of reusing
 * ToolId: the browser exposes a different, read/write-safe surface (Pi,
 * ZCode, and Droid are not launch adapters yet).
 */
export type SettingsUiToolId = "claude" | "codex" | "pi" | "zcode" | "droid";
export type SettingsUiFormat = "json" | "toml";
export type SettingsUiSource = "user" | "project" | "local" | "app" | "cli";

export interface SettingsUiDocumentSummary {
  id: string;
  tool: SettingsUiToolId;
  label: string;
  description: string;
  format: SettingsUiFormat;
  source: SettingsUiSource;
  path: string;
  displayPath: string;
  exists: boolean;
  sensitive: boolean;
  size?: number;
  lastModified?: string;
}

export interface SettingsUiToolSummary {
  id: SettingsUiToolId;
  label: string;
  description: string;
  documents: SettingsUiDocumentSummary[];
}

export interface SettingsUiCatalog {
  tools: SettingsUiToolSummary[];
  cwd: string;
  platform: NodeJS.Platform;
}

export interface SettingsUiValidationError {
  message: string;
  line?: number;
  column?: number;
}

export interface SettingsUiValidation {
  valid: boolean;
  error?: SettingsUiValidationError;
}

export interface SettingsUiDocument extends SettingsUiDocumentSummary {
  content: string;
  revision: string | null;
  validation: SettingsUiValidation;
}

/**
 * Launch-related types
 */

/**
 * Launch payload
 */
export interface LaunchPayload {
  tool: ToolId;
  yolo?: boolean; // defaults to true
  args?: string[]; // additional args forwarded to the tool
  cwd?: string; // working directory
  resume?: boolean; // show session picker (claude -r, codex resume)
  continue?: boolean; // continue most recent session (claude -c, codex resume --last)
  settings?: string; // settings variant/profile or file path (tool-specific)
}

/**
 * Launch result
 */
export interface LaunchResult<TData = ConfigObject> {
  success: boolean;
  pid?: number; // spawned process ID
  command?: string; // full command string
  message?: string;
  data?: TData;
}

/**
 * Launch command specification
 */
export interface LaunchCommandSpec {
  executable: string; // binary name or path
  baseArgs: string[]; // default arguments
  yoloArgs?: string[]; // extra arguments used in yolo mode
  envVars?: Record<string, string>; // environment variables
}
