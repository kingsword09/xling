/**
 * xling models command
 * Quickly query which models a provider/channel exposes via its
 * OpenAI-compatible `/v1/models` endpoint. Read-only: never touches config.
 */

import { Command, Flags, Interfaces } from "@oclif/core";
import { promptSecret, promptUser } from "@/utils/cli.ts";
import { formatJson } from "@/utils/format.ts";
import { ModelProbeError } from "@/utils/errors.ts";
import { probeModels, type ProbedModel } from "@/services/models/probe.ts";

export default class ModelsCommand extends Command {
  static summary = "List the models a provider/channel exposes";

  static description = `
    Query an OpenAI-compatible provider's /v1/models endpoint and print the
    available model ids. This is a read-only lookup: it never reads or writes
    your xling configuration.

    Provide --url and --key as flags, or run without them to be prompted
    interactively (the API key input is masked).
  `;

  static examples: Command.Example[] = [
    {
      description: "Prompt for URL and API key interactively",
      command: "<%= config.bin %> <%= command.id %>",
    },
    {
      description: "Query a provider directly",
      command:
        "<%= config.bin %> <%= command.id %> --url https://api.openai.com/v1 --key sk-...",
    },
    {
      description: "Filter results by keyword",
      command:
        "<%= config.bin %> <%= command.id %> --url https://openrouter.ai/api/v1 --key sk-... --filter claude",
    },
    {
      description: "Machine-readable JSON output",
      command:
        "<%= config.bin %> <%= command.id %> --url https://api.openai.com/v1 --key sk-... --json",
    },
  ];

  static flags: Interfaces.FlagInput = {
    url: Flags.string({
      char: "u",
      description: "Provider base URL (e.g. https://api.openai.com/v1)",
      required: false,
    }),
    key: Flags.string({
      char: "k",
      description: "API key (prompted securely when omitted)",
      required: false,
    }),
    filter: Flags.string({
      char: "f",
      description: "Only show model ids containing this keyword (case-insensitive)",
      required: false,
    }),
    json: Flags.boolean({
      description: "Output the raw response as JSON",
      default: false,
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelsCommand);

    try {
      const url = flags.url ?? (await promptUser("Provider base URL: "));
      if (!url.trim()) {
        this.error("A provider base URL is required.", { exit: 1 });
      }

      const key = flags.key ?? (await promptSecret("API key: "));

      const result = await probeModels({ baseUrl: url, apiKey: key });
      const filtered = this.#applyFilter(result.models, flags.filter);

      if (flags.json) {
        this.log(
          formatJson({
            endpoint: result.endpoint,
            count: filtered.length,
            models: filtered,
          }),
        );
        return;
      }

      this.#renderList(filtered, result.models.length, flags.filter);
    } catch (error) {
      if (error instanceof ModelProbeError) {
        this.error(error.message, { exit: 1 });
      }
      this.error((error as Error).message, { exit: 1 });
    }
  }

  #applyFilter(models: ProbedModel[], filter?: string): ProbedModel[] {
    if (!filter) {
      return models;
    }
    const needle = filter.toLowerCase();
    return models.filter((model) => model.id.toLowerCase().includes(needle));
  }

  #renderList(
    models: ProbedModel[],
    total: number,
    filter?: string,
  ): void {
    if (models.length === 0) {
      const suffix = filter ? ` matching "${filter}"` : "";
      this.log(`No models found${suffix}.`);
      return;
    }

    for (const model of models) {
      this.log(model.id);
    }

    const shown =
      filter && models.length !== total
        ? `${models.length} of ${total} models`
        : `${models.length} models`;
    this.log(`\n${shown}`);
  }
}
