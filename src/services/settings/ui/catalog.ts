import os from "node:os";
import path from "node:path";

import type {
  SettingsUiFormat,
  SettingsUiSource,
  SettingsUiToolId,
} from "@/domain/types.ts";

export interface SettingsUiPathContext {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDirectory?: string;
  platform?: NodeJS.Platform;
}

export interface SettingsUiDocumentDefinition {
  id: string;
  tool: SettingsUiToolId;
  label: string;
  description: string;
  format: SettingsUiFormat;
  source: SettingsUiSource;
  path: string;
  displayPath: string;
  sensitive: boolean;
  initialContent: string;
}

export interface SettingsUiToolDefinition {
  id: SettingsUiToolId;
  label: string;
  description: string;
}

export interface ResolvedSettingsUiCatalog {
  cwd: string;
  platform: NodeJS.Platform;
  tools: SettingsUiToolDefinition[];
  documents: SettingsUiDocumentDefinition[];
}

export const SETTINGS_UI_TOOLS: SettingsUiToolDefinition[] = [
  {
    id: "claude",
    label: "Claude",
    description: "用户、项目与本地覆盖",
  },
  {
    id: "codex",
    label: "Codex",
    description: "模型、Provider 与运行选项",
  },
  {
    id: "pi",
    label: "Pi",
    description: "全局设置、自定义模型与项目覆盖",
  },
  {
    id: "zcode",
    label: "ZCode",
    description: "CLI Agent 与桌面 App 使用独立目录",
  },
  {
    id: "droid",
    label: "Droid",
    description: "Factory 设置、覆盖项与 MCP",
  },
];

function resolveUserPath(
  value: string,
  cwd: string,
  homeDirectory: string,
  pathApi: typeof path.posix,
): string {
  const trimmed = value.trim();
  if (trimmed === "~") return homeDirectory;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return pathApi.join(homeDirectory, trimmed.slice(2));
  }
  if (pathApi.isAbsolute(trimmed)) return pathApi.normalize(trimmed);
  return pathApi.resolve(cwd, trimmed);
}

function displayPath(
  filePath: string,
  homeDirectory: string,
  pathApi: typeof path.posix,
): string {
  const relative = pathApi.relative(homeDirectory, filePath);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${pathApi.sep}`) ||
    pathApi.isAbsolute(relative)
  ) {
    return filePath;
  }
  return pathApi.join("~", relative);
}

function configuredDirectory(
  value: string | undefined,
  fallback: string,
  cwd: string,
  homeDirectory: string,
  pathApi: typeof path.posix,
): string {
  return value?.trim()
    ? resolveUserPath(value, cwd, homeDirectory, pathApi)
    : fallback;
}

export function resolveSettingsUiCatalog(
  context: SettingsUiPathContext = {},
): ResolvedSettingsUiCatalog {
  const env = context.env ?? process.env;
  const platform = context.platform ?? process.platform;
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const cwd = context.cwd ?? process.cwd();
  const environmentHome =
    (platform === "win32" ? env.USERPROFILE : env.HOME)?.trim() || undefined;
  const homeDirectory =
    context.homeDirectory ?? environmentHome ?? os.homedir();

  const claudeDirectory = configuredDirectory(
    env.CLAUDE_CONFIG_DIR,
    pathApi.join(homeDirectory, ".claude"),
    cwd,
    homeDirectory,
    pathApi,
  );
  const codexDirectory = configuredDirectory(
    env.CODEX_HOME,
    pathApi.join(homeDirectory, ".codex"),
    cwd,
    homeDirectory,
    pathApi,
  );
  const piDirectory = configuredDirectory(
    env.PI_CODING_AGENT_DIR,
    pathApi.join(homeDirectory, ".pi", "agent"),
    cwd,
    homeDirectory,
    pathApi,
  );
  const zcodeDataHome = configuredDirectory(
    env.ZCODE_DATA_BASE_DIR,
    homeDirectory,
    cwd,
    homeDirectory,
    pathApi,
  );
  const zcodeAppDirectory = pathApi.join(zcodeDataHome, ".zcode", "v2");
  const zcodeCliDirectory = pathApi.join(homeDirectory, ".zcode", "cli");
  const droidUserDirectory = pathApi.join(homeDirectory, ".factory");
  const droidProjectDirectory = pathApi.join(cwd, ".factory");

  const jsonInitialContent = "{\n}\n";
  const document = (
    definition: Omit<
      SettingsUiDocumentDefinition,
      "displayPath" | "initialContent"
    >,
  ): SettingsUiDocumentDefinition => ({
    ...definition,
    displayPath: displayPath(definition.path, homeDirectory, pathApi),
    initialContent: definition.format === "json" ? jsonInitialContent : "",
  });

  const documents: SettingsUiDocumentDefinition[] = [
    document({
      id: "claude-user",
      tool: "claude",
      label: "用户配置",
      description: "对所有 Claude Code 项目生效",
      format: "json",
      source: "user",
      path: pathApi.join(claudeDirectory, "settings.json"),
      sensitive: true,
    }),
    document({
      id: "claude-project",
      tool: "claude",
      label: "项目配置",
      description: "当前工作目录的共享配置",
      format: "json",
      source: "project",
      path: pathApi.join(cwd, ".claude", "settings.json"),
      sensitive: false,
    }),
    document({
      id: "claude-local",
      tool: "claude",
      label: "本地覆盖",
      description: "当前项目、不进入版本控制的覆盖项",
      format: "json",
      source: "local",
      path: pathApi.join(cwd, ".claude", "settings.local.json"),
      sensitive: true,
    }),
    document({
      id: "codex-user",
      tool: "codex",
      label: "用户配置",
      description: "Codex 模型、Provider 与运行选项",
      format: "toml",
      source: "user",
      path: pathApi.join(codexDirectory, "config.toml"),
      sensitive: true,
    }),
    document({
      id: "pi-user-settings",
      tool: "pi",
      label: "用户设置",
      description: "Pi 的主题、资源与行为设置",
      format: "json",
      source: "user",
      path: pathApi.join(piDirectory, "settings.json"),
      sensitive: false,
    }),
    document({
      id: "pi-user-models",
      tool: "pi",
      label: "自定义模型",
      description: "Provider、模型与自定义端点",
      format: "json",
      source: "user",
      path: pathApi.join(piDirectory, "models.json"),
      sensitive: true,
    }),
    document({
      id: "pi-project-settings",
      tool: "pi",
      label: "项目设置",
      description: "当前工作目录的 Pi 覆盖配置",
      format: "json",
      source: "project",
      path: pathApi.join(cwd, ".pi", "settings.json"),
      sensitive: false,
    }),
    document({
      id: "zcode-cli-config",
      tool: "zcode",
      label: "CLI Agent 主配置",
      description:
        "仅影响 zcode 命令行：Provider、模型、权限、MCP、插件、技能与终端行为",
      format: "json",
      source: "cli",
      path: pathApi.join(zcodeCliDirectory, "config.json"),
      sensitive: true,
    }),
    document({
      id: "zcode-app-config",
      tool: "zcode",
      label: "App Provider 配置",
      description: "仅影响 ZCode 桌面 App：模型 Provider、接口端点与账号参数",
      format: "json",
      source: "app",
      path: pathApi.join(zcodeAppDirectory, "config.json"),
      sensitive: true,
    }),
    document({
      id: "zcode-app-settings",
      tool: "zcode",
      label: "App 偏好与状态",
      description:
        "仅影响 ZCode 桌面 App：语言、终端、任务、最近项目与工作区状态",
      format: "json",
      source: "app",
      path: pathApi.join(zcodeAppDirectory, "setting.json"),
      sensitive: false,
    }),
    document({
      id: "droid-user-settings",
      tool: "droid",
      label: "用户设置",
      description: "Factory Droid 的全局行为、模型与终端偏好",
      format: "json",
      source: "user",
      path: pathApi.join(droidUserDirectory, "settings.json"),
      sensitive: true,
    }),
    document({
      id: "droid-user-local",
      tool: "droid",
      label: "用户本地覆盖",
      description: "仅在当前机器生效的用户级覆盖项",
      format: "json",
      source: "local",
      path: pathApi.join(droidUserDirectory, "settings.local.json"),
      sensitive: true,
    }),
    document({
      id: "droid-user-mcp",
      tool: "droid",
      label: "用户 MCP",
      description: "对所有项目可用的个人 MCP Servers",
      format: "json",
      source: "user",
      path: pathApi.join(droidUserDirectory, "mcp.json"),
      sensitive: true,
    }),
    document({
      id: "droid-project-settings",
      tool: "droid",
      label: "项目设置",
      description: "当前项目共享的 Factory Droid 设置",
      format: "json",
      source: "project",
      path: pathApi.join(droidProjectDirectory, "settings.json"),
      sensitive: false,
    }),
    document({
      id: "droid-project-local",
      tool: "droid",
      label: "项目本地覆盖",
      description: "当前项目、不进入版本控制的机器专属设置",
      format: "json",
      source: "local",
      path: pathApi.join(droidProjectDirectory, "settings.local.json"),
      sensitive: true,
    }),
    document({
      id: "droid-project-mcp",
      tool: "droid",
      label: "项目 MCP",
      description: "当前项目共享的 MCP Servers",
      format: "json",
      source: "project",
      path: pathApi.join(droidProjectDirectory, "mcp.json"),
      sensitive: true,
    }),
  ];

  return {
    cwd,
    platform,
    tools: SETTINGS_UI_TOOLS,
    documents,
  };
}
