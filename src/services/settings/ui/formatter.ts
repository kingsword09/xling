import type { Taplo } from "@taplo/lib";
import { applyEdits, format as formatJson } from "jsonc-parser";

import type { SettingsUiFormat } from "@/domain/types.ts";

let taploPromise: Promise<Taplo> | undefined;

function getTaplo(): Promise<Taplo> {
  taploPromise ??= import("@taplo/lib")
    .then(({ Taplo }) => Taplo.initialize())
    .catch((error: unknown) => {
      taploPromise = undefined;
      throw error;
    });
  return taploPromise;
}

export async function formatSettingsUiContent(
  format: SettingsUiFormat,
  content: string,
): Promise<string> {
  if (format === "json") {
    return applyEdits(
      content,
      formatJson(content, undefined, {
        insertSpaces: true,
        tabSize: 2,
        eol: "\n",
        insertFinalNewline: true,
        keepLines: false,
      }),
    );
  }

  const taplo = await getTaplo();
  return taplo.format(content, {
    options: {
      indentString: "  ",
      trailingNewline: true,
      reorderKeys: false,
      allowedBlankLines: 1,
      crlf: false,
    },
  });
}
