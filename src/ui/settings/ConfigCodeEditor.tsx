import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import {
  type Diagnostic,
  lintGutter,
  lintKeymap,
  setDiagnostics,
} from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useMemo, useRef } from "react";

import type { SettingsUiFormat, SettingsUiValidation } from "@/domain/types.ts";

export interface ConfigCodeEditorProps {
  value: string;
  format: SettingsUiFormat;
  readOnly: boolean;
  validation: SettingsUiValidation | null;
  ariaLabel: string;
  onChange: (value: string) => void;
}

const tomlLanguage = StreamLanguage.define(toml);

const configHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "oklch(0.48 0.14 245)" },
  {
    tag: [tags.string, tags.special(tags.string)],
    color: "oklch(0.45 0.12 150)",
  },
  { tag: [tags.number, tags.bool, tags.null], color: "oklch(0.54 0.16 38)" },
  { tag: [tags.keyword, tags.atom], color: "oklch(0.5 0.14 305)" },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: "oklch(0.56 0.025 230)",
    fontStyle: "italic",
  },
  { tag: [tags.punctuation, tags.separator], color: "oklch(0.42 0.035 245)" },
  {
    tag: tags.invalid,
    color: "oklch(0.56 0.18 25)",
    textDecoration: "underline wavy",
  },
]);

function languageFor(format: SettingsUiFormat): Extension {
  return format === "json" ? json() : tomlLanguage;
}

function contentAttributes(
  ariaLabel: string,
  validation: SettingsUiValidation | null,
): Extension {
  return EditorView.contentAttributes.of({
    "aria-label": ariaLabel,
    "aria-invalid": validation?.valid === false ? "true" : "false",
    spellcheck: "false",
  });
}

function diagnosticsFor(
  state: EditorState,
  validation: SettingsUiValidation | null,
  format: SettingsUiFormat,
): Diagnostic[] {
  const error = validation?.valid === false ? validation.error : undefined;
  if (!error) return [];

  let from = 0;
  let to = Math.min(1, state.doc.length);
  if (error.line !== undefined) {
    const lineNumber = Math.min(Math.max(1, error.line), state.doc.lines);
    const line = state.doc.line(lineNumber);
    const column = Math.max(0, (error.column ?? 1) - 1);
    from = Math.min(line.from + column, line.to);
    to = Math.min(Math.max(from + 1, from), line.to);
  }

  return [
    {
      from,
      to,
      severity: "error",
      message: error.message,
      source: format.toUpperCase(),
    },
  ];
}

export function ConfigCodeEditor({
  value,
  format,
  readOnly,
  validation,
  ariaLabel,
  onChange,
}: ConfigCodeEditorProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const applyingExternalValueRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const compartments = useMemo(
    () => ({
      attributes: new Compartment(),
      language: new Compartment(),
      readOnly: new Compartment(),
    }),
    [],
  );
  const initialProps = useRef({
    value,
    format,
    readOnly,
    validation,
    ariaLabel,
  });

  useEffect(() => {
    const parent = mountRef.current;
    if (!parent) return;

    const initial = initialProps.current;
    const state = EditorState.create({
      doc: initial.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter({ openText: "⌄", closedText: "›" }),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        EditorState.tabSize.of(2),
        indentUnit.of("  "),
        indentOnInput(),
        syntaxHighlighting(configHighlightStyle),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        lintGutter(),
        compartments.language.of(languageFor(initial.format)),
        compartments.readOnly.of([
          EditorState.readOnly.of(initial.readOnly),
          EditorView.editable.of(!initial.readOnly),
        ]),
        compartments.attributes.of(
          contentAttributes(initial.ariaLabel, initial.validation),
        ),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || applyingExternalValueRef.current) return;
          onChangeRef.current(update.state.doc.toString());
        }),
        keymap.of([
          indentWithTab,
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          ...lintKeymap,
        ]),
      ],
    });
    const view = new EditorView({ state, parent });
    viewRef.current = view;
    view.dispatch(
      setDiagnostics(
        view.state,
        diagnosticsFor(view.state, initial.validation, initial.format),
      ),
    );

    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [compartments]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    applyingExternalValueRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
        annotations: Transaction.addToHistory.of(false),
      });
    } finally {
      applyingExternalValueRef.current = false;
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.language.reconfigure(languageFor(format)),
    });
  }, [compartments, format]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.readOnly.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [compartments, readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartments.attributes.reconfigure(
        contentAttributes(ariaLabel, validation),
      ),
    });
    view.dispatch(
      setDiagnostics(
        view.state,
        diagnosticsFor(view.state, validation, format),
      ),
    );
  }, [ariaLabel, compartments, format, validation, value]);

  return (
    <div
      ref={mountRef}
      className="settings-codemirror"
      aria-busy={readOnly || undefined}
    />
  );
}
