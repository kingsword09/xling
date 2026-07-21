# Settings Command Documentation

## Overview

The `settings` command provides a unified interface for managing configuration settings across multiple AI CLI tools. CLI subcommands support Claude Code, Codex, Gemini CLI, and the xling prompt router; the local browser workspace supports Claude, Codex, Pi, ZCode, and Factory Droid.

## Commands

### settings:ui

Open a local browser workspace with branded tool switching on the left and a syntax-aware JSON/TOML editor on the right. The editor includes highlighting, line numbers, folding, bracket matching, automatic closing, search, indentation, and inline syntax diagnostics. Saving automatically formats JSON with two-space indentation and TOML with Taplo while preserving comments.

**Usage:**
```bash
xling settings:ui [OPTIONS]
```

**Options:**
- `-p, --port <port>`: Local server port; use `0` for automatic OS allocation [default: 3456]
- `--open/--no-open`: Open the default browser [default: open]

**Examples:**
```bash
# Build once, then open the configuration workspace
bun run build
./dist/run.js settings:ui

# Start without opening a browser
./dist/run.js settings:ui --port 4567 --no-open

# Let the operating system select any free port
./dist/run.js settings:ui --port 0
```

The command binds only to `127.0.0.1`. If the default port is occupied, it automatically tries the next nine ports; an explicitly supplied non-zero port remains strict and reports a clear error when unavailable. A one-time URL token is exchanged for an `HttpOnly`, `SameSite=Strict` cookie before the workspace loads. The API accepts only fixed document IDs, validates and formats JSON/TOML before saving, detects edits made by another process, creates `.bak` files, and writes through an atomic rename.

| Tool | Browser-editable files |
|------|------------------------|
| Claude | `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json` |
| Codex | `$CODEX_HOME/config.toml` or `~/.codex/config.toml` |
| Pi | `$PI_CODING_AGENT_DIR/settings.json`, `$PI_CODING_AGENT_DIR/models.json`, `.pi/settings.json` |
| ZCode CLI Agent | `~/.zcode/cli/config.json` |
| ZCode App | `~/.zcode/v2/config.json`, `~/.zcode/v2/setting.json` |
| Factory Droid | `~/.factory/settings.json`, `~/.factory/settings.local.json`, `~/.factory/mcp.json`, `.factory/settings.json`, `.factory/settings.local.json`, `.factory/mcp.json` |

ZCode CLI Agent and ZCode Desktop App do not share configuration files:

- `~/.zcode/cli/config.json` controls the command-line Agent, including providers, models, permissions, MCP, plugins, and skills.
- `~/.zcode/v2/config.json` stores the Desktop App provider catalog and endpoint/account parameters.
- `~/.zcode/v2/setting.json` stores Desktop App preferences and local state such as language, terminal behavior, recent projects, and workspace state.

`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`, and `ZCODE_DATA_BASE_DIR` are honored. Windows paths use `%USERPROFILE%` and native separators. Pi `auth.json`, Codex `auth.json`, ZCode `credentials.json`, Factory authentication/history/session data, logs, SQLite databases, and certificates are intentionally excluded.

#### AI SDK model catalog

Use **模型目录** in the editor header to open an on-demand model reference panel backed by [`models.dev`](https://models.dev). The panel is code-split from the initial settings bundle and the full upstream catalog is fetched only after it is opened.

It supports:

- search across model ID, display name, Provider, family, and description;
- Provider filters plus reasoning, tool-call, structured-output, image-input, and open-weight capability filters;
- context/input/output token limits, modalities, reasoning controls, release/knowledge dates, and per-million-token reference pricing;
- copying the raw model ID;
- generating a configuration fragment for the currently selected file.

| Active file | Generated fragment |
|-------------|--------------------|
| Claude `settings.json` | `env.ANTHROPIC_MODEL` model selection |
| Codex `config.toml` | `model` and `model_context_window` |
| Pi `models.json` | model entry with reasoning, input modalities, limits, and Pi-formatted cost tiers |
| ZCode CLI/App `config.json` | `provider.<id>.models` entry using ZCode's native models.dev-compatible metadata |
| Factory Droid settings | `customModels` entry with context/output limits, thinking, image support, and endpoint/key placeholders |

Pi preference files, ZCode App `setting.json`, and MCP files do not accept model metadata. The panel identifies these cases and avoids generating a misleading fragment; the model ID remains independently copyable.

The local server keeps a one-hour in-memory cache, revalidates with the upstream ETag, and can serve the last successful catalog as stale data during a temporary network failure. Catalog pricing and limits are reference metadata and should be checked against the Provider's official documentation before production use. No API key is required for the public catalog, and no configuration-file contents are sent upstream.

---

### settings:list

List all configuration settings for a specified tool and scope.

**Usage:**
```bash
xling settings:list [OPTIONS]
```

**Options:**
- `-t, --tool <tool>`: AI CLI tool to manage (claude|codex|gemini|xling) [default: claude]
- `-s, --scope <scope>`: Configuration scope (user|project|local|system) [default: user]
- `--json`: Output structured JSON (disabled by default)
- `--table`: Render a table instead of the summary view

**Examples:**
```bash
# List Claude Code user settings (summary)
xling settings:list --tool claude --scope user

# List Codex settings as a table
xling settings:list --tool codex --table

# Show Gemini project settings as JSON
xling settings:list -t gemini -s project --json

# Inspect xling prompt router config location
xling settings:list --tool xling --scope user
```

**Claude Variant Discovery:** When `--tool claude`, this command lists every
`settings*.json` file (e.g., `settings.hxi.json`) alongside the active
`settings.json`, making it easier to inspect which variants are available before
switching.

**Codex Provider View:** When `--tool codex`, the command focuses on the
`model_providers` table inside `~/.codex/config.toml` and also reports saved auth
profiles from `~/.codex/auth-profiles/`, so you can review provider aliases, base
URLs, wire API types, and which auth profiles are available (and currently active)
without scrolling through the rest of the file.

The default view is a concise YAML-style summary so you can see which config files exist at a glance. Use `--table` or `--json` when you need more detail.

---

### settings:get

Display the full configuration file for the selected tool/scope.

**Usage:**
```bash
xling settings:get [OPTIONS]
```

**Options:**
- `-t, --tool <tool>`: AI CLI tool to manage (claude|codex|gemini|xling) [default: claude]
- `-s, --scope <scope>`: Configuration scope (user|project|local|system) [default: user]
- `--json`: Output structured JSON instead of the raw file contents

**Examples:**
```bash
# Show Claude user settings (plain text)
xling settings:get --tool claude --scope user

# Inspect a Claude variant (e.g., settings.hxi.json)
xling settings:get hxi --tool claude --scope user

# Dump Codex config as JSON
xling settings:get --tool codex --json

# View xling prompt router config (or default template)
xling settings:get --tool xling --scope user
```

When a positional argument is provided, it only applies to `--tool claude`. The command looks for `settings.<name>.json` or `settings-<name>.json` and loads the matching variant.

---

### settings:set

Open settings files in your IDE or add Codex model providers.

**Usage:**
```bash
xling settings:set [OPTIONS]
```

**Options:**
- `-t, --tool <tool>`: AI CLI tool to manage (claude|codex|gemini|xling) [default: claude]
- `-s, --scope <scope>`: Configuration scope (user|project|local|system) [default: user]
- `--name <variant>`: Claude variant to edit (default: `default`, i.e., `settings.json`)
- `--ide <cmd>`: Editor command/alias (default: `code` -> VS Code)
- `--json/--no-json`: JSON output is default; use `--no-json` for plain text

**Examples:**
```bash
# Create/edit settings.hxi.json in VS Code
xling settings:set --tool claude --scope user --name hxi

# Open default settings in Cursor
xling settings:set --tool claude --scope project --name default --ide cursor --no-json

# Add a Codex provider interactively
xling settings:set --tool codex --scope user

# Edit xling prompt router config
xling settings:set --tool xling --scope user --ide cursor
```

`settings:set` no longer writes individual keys for Claude/Xling/Gemini; Codex now provides a small interactive wizard that writes a new `[model_providers.<name>]` section with `name`, `base_url`, `wire_api="responses"`, and the required `experimental_bearer_token`.

> Note: `settings:*` commands rely only on flags such as `--tool`, `--scope`, `--name`, and `--ide`; key-level overrides like `developerShortcuts.runCommand` are intentionally unsupported.

---

### settings:switch

Switch to a different configuration profile (Codex), activate a
`settings.<variant>.json` file for Claude, or switch the default model for Xling.

**Usage:**
```bash
xling settings:switch [profile] [OPTIONS]
```

**Arguments:**
- `profile`: Profile/model name to switch to (optional - interactive selection if omitted)

**Options:**
- `-t, --tool <tool>`: AI CLI tool to manage (claude|codex|gemini|xling) [default: claude]
- `-s, --scope <scope>`: Configuration scope (user|project|local|system) [default: user]
- `--json`: Output JSON instead of interactive text
- `--force`: Skip confirmation prompts (Claude only)
- `--backup`: Create a .bak backup when switching (Claude only)

**Examples:**
```bash
# Switch to OSS profile (Codex)
xling settings:switch oss --tool codex

# Activate settings.hxi.json (Claude user scope)
xling settings:switch hxi --tool claude --scope user

# Swap Codex to the production profile
xling settings:switch production --tool codex

# Apply without prompts and emit JSON
xling settings:switch hxi --tool claude --scope user --force --json

# Keep a backup while switching Claude settings
xling settings:switch stable --tool claude --scope user --backup

# Interactive model selection for Xling
xling settings:switch --tool xling

# Switch Xling default model directly
xling settings:switch claude-sonnet-4-20250514 --tool xling
```

**Interactive Selection:**

When no profile argument is provided, the command shows an interactive selection menu:

```
$ xling settings:switch --tool xling

Select a profile to switch to:
  1) [anthropic] claude-sonnet-4-20250514
  2) [anthropic] claude-3-5-haiku-20241022
  3) [openai] gpt-4o (current)
  4) [openai] gpt-4o-mini
  5) [deepseek] deepseek-chat
Enter number or name: 1

Set default model to "claude-sonnet-4-20250514"
  File: /Users/xxx/.claude/xling.json
```

You can enter either the number or the model name directly.

**Notes:**
- **Codex:** Profiles must be defined in `~/.codex/config.toml` under the
  `[profiles.<name>]` section, or available as auth profiles in `~/.codex/auth-profiles/`.
- **Claude:** Copies the requested `settings.<variant>.json` (or
  `settings-<variant>.json`) over the active `settings.json` for the selected
  scope. Prints a unified diff and prompts for `overwrite / backup / cancel`. Use `--force` for non-interactive runs and add `--backup` to keep a `.bak`.
- **Xling:** Updates the `defaultModel` field in `~/.claude/xling.json` directly without creating backup files. The model list is derived from all configured providers.

---

### settings:inspect

Display information about the configuration file.

**Usage:**
```bash
xling settings:inspect [OPTIONS]
```

**Options:**
- `-t, --tool <tool>`: AI CLI tool to manage (claude|codex|gemini|xling) [default: claude]
- `-s, --scope <scope>`: Configuration scope (user|project|local|system) [default: user]
- `--json/--no-json`: JSON output is default; use `--no-json` for plain text

**Output:**
- File path
- Existence status
- File size (if exists)
- Last modified date (if exists)
- File contents (if exists)

**Examples:**
```bash
# Inspect Claude Code user settings
xling settings:inspect --tool claude --scope user

# Inspect Codex config with human-readable output
xling settings:inspect --tool codex --no-json

# Check Gemini system config location
xling settings:inspect --tool gemini --scope system --no-json

# Confirm xling prompt router config exists
xling settings:inspect --tool xling
```

---

### settings:sync

Sync `config.toml` between Claude Code and Codex. Default direction is
Claude -> Codex; pass `--reverse` for Codex -> Claude.

**Usage:**
```bash
xling settings:sync [OPTIONS]
```

**Options:**
- `--source <path>`: Source `config.toml` (defaults to Claude unless `--reverse`)
- `--target <path>`: Target `config.toml` (defaults to Codex unless `--reverse`)
- `--backup/--no-backup`: Create a `.bak` of the target before overwriting (default: `--no-backup`)
- `--force`: Apply without prompts (overwrites unless `--backup` is set)
- `--dry-run`: Show diff only, no writes
- `--json`: Emit structured JSON output
- `--reverse`: Copy Codex -> Claude instead of Claude -> Codex

**Examples:**
```bash
# Preview diff only (no writes)
xling settings:sync --dry-run

# Sync after reviewing prompt (choose overwrite/backup/cancel)
xling settings:sync

# Use explicit paths and skip backup
xling settings:sync --source ~/.claude/config.toml --target ~/.codex/config.toml --no-backup

# Reverse sync (Codex -> Claude)
xling settings:sync --reverse
```

The command prints a unified diff first. When not running with `--force` or `--dry-run`, you'll be prompted to overwrite, backup+overwrite, or cancel. If the files are already identical, it exits without changes.

---

### settings:auth

Manage Codex auth profiles (save the current `auth.json` as a profile, list profiles, delete one, or restore a saved profile back into `auth.json`).

**Usage:**
```bash
xling settings:auth [OPTIONS]
```

**Options:**
- `-t, --tool <tool>`: AI CLI tool (codex only)
- `-s, --save <name>`: Save the current `auth.json` as a named profile (use `--force` to overwrite)
- `-d, --delete <name>`: Delete a saved auth profile
- `-r, --restore <name>`: Restore a saved auth profile into `auth.json`
- `-f, --force`: Overwrite an existing profile when used with `--save`
- `--json`: Output JSON instead of text

**Behavior:**
- With no flags, the command lists all saved auth profiles.
- Saving removes the existing `auth.json` after copying it to `~/.codex/auth-profiles/<name>.json`, so you can log in with another account.
- Deleting removes the specified profile file from `~/.codex/auth-profiles/`.

**Examples:**
```bash
# List all saved auth profiles
xling settings:auth --tool codex

# Save current auth with overwrite
xling settings:auth --save personal --tool codex --force

# Delete an auth profile
xling settings:auth --delete old-account --tool codex

# Restore a profile back to auth.json
xling settings:auth --restore personal --tool codex
```

---

## Configuration Scopes

### Claude Code

- **user**: `~/.claude/settings.json` - Global user settings
- **project**: `.claude/settings.json` - Project-specific settings
- **local**: `.claude/settings.local.json` - Local overrides (gitignored)

### Codex

- **user**: `~/.codex/config.toml` - Global user settings

### Gemini CLI

- **user**: `~/.gemini/settings.json` - Global user settings
- **project**: `.gemini/settings.json` - Project-specific settings
- **system**: Platform-dependent system-wide settings
  - macOS: `/Library/Application Support/Gemini/settings.json`
  - Linux: `/etc/gemini/settings.json`
  - Windows: `C:\ProgramData\Gemini\settings.json`

### Xling Prompt Router

- **user**: `~/.claude/xling.json` - Provider, model, and retry policy configuration (user scope only)

---

## JSON Output

Output defaults vary by command:
- `settings:list`: YAML-style summary by default (`--json` or `--table` for structure)
- `settings:set` and `settings:inspect`: JSON by default (`--no-json` for human-readable)
- `settings:get` and `settings:switch`: Human-readable by default (`--json` for scripts)

```bash
# Summary output (default)
xling settings:list --tool claude

# Emit JSON for scripting
xling settings:get --tool codex --json
xling settings:inspect --tool claude --scope user

# Human-readable edit flow
xling settings:set --tool claude --scope user --no-json

# Table output for quick inspection
xling settings:list --tool claude --scope user --table
```

## Error Handling

Common errors and solutions:

### Config file not found
```
Error: Config file not found: ~/.claude/settings.json
```
**Solution:** The configuration file doesn't exist. Use `settings:set` to create it.

### Invalid scope
```
Error: Invalid scope: system
```
**Solution:** The specified scope is not supported by the tool. Check supported scopes for each tool.

### Unsupported tool
```
Error: Unsupported tool: unknown
```
**Solution:** Use one of the supported tools: claude, codex, gemini, or xling.

---

## Best Practices

1. **Flag everything**: Pass `--tool`, `--scope`, and `--name` explicitly instead of relying on defaults.
2. **Backup important configs**: Configuration files are automatically backed up with `.bak` extension
3. **Use JSON output for scripting**: Add `--json` when scripting and use `--no-json` on commands like `settings:set`/`settings:inspect` when you want human-readable output.
4. **Scope appropriately**: Use `user` for personal/global settings and `project` for repository-scoped overrides.
5. **Prefer IDE edits**: Use `settings:set --name ...` to open the target file and edit holistically instead of writing piecemeal changes.

---

## Examples

### Complete Workflow

```bash
# 1. Inspect current configuration
xling settings:inspect --tool claude --scope user

# 2. List available variants (YAML summary)
xling settings:list --tool claude --scope user

# 3. Open a variant in VS Code
xling settings:set --tool claude --scope user --name hxi

# 4. After editing, view the raw file
xling settings:get --tool claude --scope user --no-json

# 5. Switch the active variant when ready
xling settings:switch hxi --tool claude --scope user

# 6. Inspect the file again after editing
xling settings:inspect --tool claude --scope user
```

### Managing Multiple Tools

```bash
# Open user-level configs for each tool
xling settings:get --tool claude --scope user
xling settings:get --tool codex --scope user
xling settings:get --tool gemini --scope user
xling settings:get --tool xling --scope user

# Edit Claude project overrides
xling settings:set --tool claude --scope project --name default
```

### Working with Profiles (Codex)

```bash
# List current settings
xling settings:list --tool codex

# Switch to OSS profile
xling settings:switch oss --tool codex

# Verify profile switch
xling settings:get current_profile --tool codex

# Switch back to production
xling settings:switch production --tool codex

# Save current auth to a named profile, then restore it later
xling settings:auth --save personal --tool codex
xling settings:auth --restore personal --tool codex
```
