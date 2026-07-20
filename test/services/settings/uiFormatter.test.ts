import { describe, expect, test } from "vitest";

import { formatSettingsUiContent } from "@/services/settings/ui/formatter.ts";

describe("settings UI formatter", () => {
  test("formats JSON without changing large integer literals", async () => {
    const formatted = await formatSettingsUiContent(
      "json",
      '{"large":9007199254740993,"nested":{"enabled":true}}',
    );

    expect(formatted).toBe(
      '{\n  "large": 9007199254740993,\n  "nested": {\n    "enabled": true\n  }\n}\n',
    );
  });

  test("formats TOML while preserving comments", async () => {
    const formatted = await formatSettingsUiContent(
      "toml",
      '# keep this comment\nmodel="gpt-5"\n\n[profiles.demo]\napproval_policy="never"',
    );

    expect(formatted).toBe(
      '# keep this comment\nmodel = "gpt-5"\n\n[profiles.demo]\napproval_policy = "never"\n',
    );
  });
});
