import { randomBytes } from "node:crypto";

import { Command, Flags, Interfaces } from "@oclif/core";
import * as open from "open";

import { validatePort } from "@/domain/validators.ts";
import {
  createSettingsUiServerWithFallback,
  DEFAULT_SETTINGS_UI_PORT,
} from "@/services/settings/ui/server.ts";

export default class SettingsUi extends Command {
  static summary = "Edit AI tool configuration files in a local browser";

  static description = `
    Start a local-only configuration workspace for Claude, Codex, Pi, ZCode, and Droid.

    The server exposes only a fixed allowlist of configuration files, validates
    and formats JSON/TOML before saving, provides syntax-aware editing, detects
    external edits, and creates a .bak file on every overwrite. Credential
    stores, logs, sessions, databases, and certificates are never exposed.
  `;

  static examples: Command.Example[] = [
    {
      description: "Open the configuration workspace",
      command: "<%= config.bin %> <%= command.id %>",
    },
    {
      description: "Use a custom port without opening the browser",
      command: "<%= config.bin %> <%= command.id %> --port 4567 --no-open",
    },
  ];

  static flags: Interfaces.FlagInput = {
    port: Flags.integer({
      char: "p",
      description:
        "Local port (default: 3456; use 0 to let the OS choose a free port)",
    }),
    open: Flags.boolean({
      description: "Open the workspace in the default browser",
      default: true,
      allowNo: true,
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(SettingsUi);
    const requestedPort = flags.port ?? DEFAULT_SETTINGS_UI_PORT;
    const port = requestedPort === 0 ? 0 : validatePort(requestedPort);
    const fallbackAttempts = flags.port === undefined ? 10 : 1;
    const token = randomBytes(24).toString("base64url");

    try {
      const context = await createSettingsUiServerWithFallback(
        {
          host: "127.0.0.1",
          port,
          token,
          cwd: process.cwd(),
        },
        fallbackAttempts,
      );
      const url = `http://${context.host}:${context.port}/settings?token=${encodeURIComponent(token)}`;

      if (port !== 0 && context.port !== port) {
        this.warn(`Port ${port} is in use; using ${context.port} instead.`);
      }
      this.log(`Configuration workspace: ${url}`);
      this.log(`Project context: ${process.cwd()}`);

      if (flags.open) {
        try {
          // @ts-ignore open's ESM declaration does not match its runtime default export.
          await open.default(url);
        } catch (error) {
          this.warn(
            `Unable to open the browser: ${(error as Error).message}. Open the URL above manually.`,
          );
        }
      }

      this.log("Press Ctrl+C to stop.");
      await new Promise<void>((resolve) => {
        context.server.once("close", resolve);
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
        this.error(
          `Port ${port} is already in use. Choose another port or use --port 0 for automatic allocation.`,
          { exit: 1 },
        );
      }
      this.error(`Unable to start settings UI: ${(error as Error).message}`, {
        exit: 1,
      });
    }
  }
}
