import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCode,
  FileJson,
  Folder,
  HardDrive,
  LoaderCircle,
  Monitor,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  SettingsUiCatalog,
  SettingsUiDocument,
  SettingsUiDocumentSummary,
  SettingsUiToolId,
  SettingsUiToolSummary,
  SettingsUiValidation,
} from "@/domain/types.ts";
import { AgentIcon } from "./AgentIcon.tsx";
import {
  fetchSettingsCatalog,
  fetchSettingsDocument,
  saveSettingsDocument,
  SettingsUiApiError,
  validateSettingsDocument,
} from "./api.ts";
import { ConfigCodeEditor } from "./ConfigCodeEditor.tsx";

const loadModelCatalogPanel = () =>
  import("./ModelCatalogPanel.tsx").then((module) => ({
    default: module.ModelCatalogPanel,
  }));
const LazyModelCatalogPanel = lazy(loadModelCatalogPanel);

const SOURCE_LABELS: Record<SettingsUiDocumentSummary["source"], string> = {
  user: "用户",
  project: "项目",
  local: "本地",
  app: "桌面 App",
  cli: "命令行",
};

interface SettingsDocumentGroup {
  id: string;
  label?: string;
  description?: string;
  documents: SettingsUiDocumentSummary[];
}

function summarizeDocument(
  document: SettingsUiDocument,
): SettingsUiDocumentSummary {
  return {
    id: document.id,
    tool: document.tool,
    label: document.label,
    description: document.description,
    format: document.format,
    source: document.source,
    path: document.path,
    displayPath: document.displayPath,
    exists: document.exists,
    sensitive: document.sensitive,
    ...(document.size === undefined ? {} : { size: document.size }),
    ...(document.lastModified === undefined
      ? {}
      : { lastModified: document.lastModified }),
  };
}

function firstDocument(tool: SettingsUiToolSummary | undefined): string | null {
  return tool?.documents[0]?.id ?? null;
}

function sourceIcon(source: SettingsUiDocumentSummary["source"]): LucideIcon {
  return source === "project" || source === "local"
    ? Folder
    : source === "app"
      ? Monitor
      : source === "cli"
        ? Terminal
        : HardDrive;
}

function documentIcon(document: SettingsUiDocumentSummary): LucideIcon {
  return document.id.includes("-mcp") ? PlugZap : sourceIcon(document.source);
}

function documentGroups(
  tool: SettingsUiToolSummary | undefined,
): SettingsDocumentGroup[] {
  if (!tool) return [];
  if (tool.id !== "zcode") {
    return [{ id: `${tool.id}-documents`, documents: tool.documents }];
  }

  return [
    {
      id: "zcode-cli",
      label: "ZCode CLI Agent",
      description: "命令行独立配置",
      documents: tool.documents.filter((document) => document.source === "cli"),
    },
    {
      id: "zcode-app",
      label: "ZCode 桌面 App",
      description: "桌面应用独立配置",
      documents: tool.documents.filter((document) => document.source === "app"),
    },
  ].filter((group) => group.documents.length > 0);
}

function formatBytes(size?: number): string {
  if (size === undefined) return "尚未创建";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function validationLabel(
  validation: SettingsUiValidation | null,
  pending: boolean,
): string {
  if (pending) return "校验中";
  if (!validation) return "等待校验";
  return validation.valid ? "语法有效" : "语法错误";
}

export function SettingsWorkspace() {
  const [catalog, setCatalog] = useState<SettingsUiCatalog | null>(null);
  const [activeToolId, setActiveToolId] = useState<SettingsUiToolId>("claude");
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [document, setDocument] = useState<SettingsUiDocument | null>(null);
  const [content, setContent] = useState("");
  const [baseline, setBaseline] = useState("");
  const [validation, setValidation] = useState<SettingsUiValidation | null>(
    null,
  );
  const [validationPending, setValidationPending] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [documentLoading, setDocumentLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [modelCatalogOpen, setModelCatalogOpen] = useState(false);
  const saveRef = useRef<() => void>(() => undefined);

  const dirty = document !== null && content !== baseline;
  const activeTool = catalog?.tools.find((tool) => tool.id === activeToolId);
  const activeDocumentGroups = documentGroups(activeTool);
  const visibleDocument = document?.id === activeDocumentId ? document : null;
  const lineCount = useMemo(
    () => Math.max(1, content.split("\n").length),
    [content],
  );
  const contentSize = useMemo(
    () => new TextEncoder().encode(content).byteLength,
    [content],
  );

  const applyDocument = useCallback((next: SettingsUiDocument) => {
    setDocument(next);
    setContent(next.content);
    setBaseline(next.content);
    setValidation(next.validation);
    setConflict(false);
  }, []);

  const loadCatalog = useCallback(async (signal?: AbortSignal) => {
    setCatalogLoading(true);
    try {
      const next = await fetchSettingsCatalog(signal);
      if (signal?.aborted) return;
      setCatalog(next);
      setActiveToolId((current) =>
        next.tools.some((tool) => tool.id === current)
          ? current
          : (next.tools[0]?.id ?? "claude"),
      );
      setActiveDocumentId((current) => {
        if (
          current &&
          next.tools.some((tool) =>
            tool.documents.some((doc) => doc.id === current),
          )
        ) {
          return current;
        }
        return firstDocument(next.tools[0]);
      });
      setError(null);
    } catch (caught) {
      if (!signal?.aborted) {
        setError(
          caught instanceof Error ? caught.message : "无法连接配置服务。",
        );
      }
    } finally {
      if (!signal?.aborted) setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  const loadDocument = useCallback(
    async (id: string, signal?: AbortSignal): Promise<boolean> => {
      setDocumentLoading(true);
      setError(null);
      try {
        const next = await fetchSettingsDocument(id, signal);
        if (signal?.aborted) return false;
        applyDocument(next);
        return true;
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof Error ? caught.message : "无法读取配置文件。",
          );
          setDocument(null);
        }
        return false;
      } finally {
        if (!signal?.aborted) setDocumentLoading(false);
      }
    },
    [applyDocument],
  );

  useEffect(() => {
    if (!activeDocumentId) return;
    const controller = new AbortController();
    void loadDocument(activeDocumentId, controller.signal);
    return () => controller.abort();
  }, [activeDocumentId, loadDocument]);

  useEffect(() => {
    if (!visibleDocument || !activeDocumentId) return;
    if (content === baseline) {
      setValidation(visibleDocument.validation);
      setValidationPending(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setValidationPending(true);
      void validateSettingsDocument(
        activeDocumentId,
        content,
        controller.signal,
      )
        .then((next) => {
          if (!controller.signal.aborted) setValidation(next);
        })
        .catch((caught) => {
          if (!controller.signal.aborted) {
            setValidation({
              valid: false,
              error: {
                message:
                  caught instanceof Error
                    ? caught.message
                    : "无法完成语法校验。",
              },
            });
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setValidationPending(false);
        });
    }, 320);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [activeDocumentId, baseline, content, visibleDocument]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const handleSave = useCallback(async () => {
    if (
      !document ||
      !dirty ||
      validationPending ||
      !validation?.valid ||
      saving
    ) {
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const saved = await saveSettingsDocument(
        document.id,
        content,
        document.revision,
      );
      applyDocument(saved);
      setCatalog((current) => {
        if (!current) return current;
        return {
          ...current,
          tools: current.tools.map((tool) => ({
            ...tool,
            documents: tool.documents.map((item) =>
              item.id === saved.id ? summarizeDocument(saved) : item,
            ),
          })),
        };
      });
      setNotice("已自动格式化并保存");
      setConflict(false);
    } catch (caught) {
      if (caught instanceof SettingsUiApiError && caught.status === 409) {
        setConflict(true);
        setError(
          "文件已在其他地方修改。请重新载入后再保存，避免覆盖外部改动。",
        );
      } else if (caught instanceof SettingsUiApiError && caught.validation) {
        setValidation(caught.validation);
        setError(caught.validation.error?.message ?? "配置文件语法无效。");
      } else {
        setError(caught instanceof Error ? caught.message : "保存失败。");
      }
    } finally {
      setSaving(false);
    }
  }, [
    applyDocument,
    content,
    dirty,
    document,
    saving,
    validation,
    validationPending,
  ]);

  useEffect(() => {
    saveRef.current = () => {
      void handleSave();
    };
  }, [handleSave]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    const previousTitle = globalThis.document.title;
    const previousLanguage = globalThis.document.documentElement.lang;
    globalThis.document.title = "xling config desk";
    globalThis.document.documentElement.lang = "zh-CN";
    return () => {
      globalThis.document.title = previousTitle;
      globalThis.document.documentElement.lang = previousLanguage;
    };
  }, []);

  const canLeaveDocument = useCallback(() => {
    if (!dirty) return true;
    return window.confirm("当前配置还有未保存的修改，确定要切换吗？");
  }, [dirty]);

  const selectTool = (tool: SettingsUiToolSummary) => {
    if (tool.id === activeToolId) return;
    if (!canLeaveDocument()) return;
    setActiveToolId(tool.id);
    setActiveDocumentId(firstDocument(tool));
    setError(null);
  };

  const selectDocument = (id: string) => {
    if (id === activeDocumentId) return;
    if (!canLeaveDocument()) return;
    setActiveDocumentId(id);
    setError(null);
  };

  const reloadDocument = async () => {
    if (!activeDocumentId) return;
    if (!canLeaveDocument()) return;
    if (await loadDocument(activeDocumentId)) setNotice("已从磁盘重新载入");
  };

  const resetBuffer = () => {
    if (!document) return;
    setContent(baseline);
    setValidation(document.validation);
    setConflict(false);
    setError(null);
  };

  const handleEditorChange = (next: string) => {
    setContent(next);
    setNotice(null);
    if (!conflict) setError(null);
  };

  const closeModelCatalog = useCallback(() => {
    setModelCatalogOpen(false);
  }, []);

  if (catalogLoading && !catalog) {
    return (
      <div
        className="settings-workspace settings-workspace--loading"
        data-settings-ui
      >
        <LoaderCircle className="settings-spinner" aria-hidden="true" />
        <span>正在读取配置目录</span>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div
        className="settings-workspace settings-workspace--error"
        data-settings-ui
      >
        <AlertTriangle aria-hidden="true" />
        <div>
          <strong>配置服务不可用</strong>
          <p>{error ?? "无法读取配置目录。"}</p>
          <button
            type="button"
            className="settings-button settings-button--primary"
            onClick={() => void loadCatalog()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            重试
          </button>
        </div>
      </div>
    );
  }

  const formatIcon = visibleDocument?.format === "toml" ? FileCode : FileJson;
  const FormatIcon = formatIcon;
  const SourceIcon = visibleDocument
    ? sourceIcon(visibleDocument.source)
    : Folder;

  return (
    <div
      className={`settings-workspace${modelCatalogOpen ? " has-model-catalog" : ""}`}
      data-settings-ui
    >
      <aside className="settings-sidebar">
        <header className="settings-brand">
          <div className="settings-brand-mark" aria-hidden="true">
            <Terminal size={17} />
          </div>
          <div>
            <strong>xling</strong>
            <span>CONFIG DESK</span>
          </div>
          <span className="settings-local-badge" title="仅监听本机地址">
            <ShieldCheck size={14} aria-hidden="true" />
            local
          </span>
        </header>

        <div className="settings-sidebar-scroll">
          <div className="settings-section-label">工具</div>
          <nav className="settings-tool-list" aria-label="配置工具">
            {catalog.tools.map((tool) => {
              const active = tool.id === activeToolId;
              return (
                <button
                  className={`settings-tool-button${active ? " is-active" : ""}`}
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectTool(tool)}
                >
                  <AgentIcon tool={tool.id} />
                  <span className="settings-tool-copy">
                    <strong>{tool.label}</strong>
                    <small>{tool.description}</small>
                  </span>
                  <span className="settings-tool-count">
                    {tool.documents.length}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="settings-section-label settings-section-label--files">
            文件
          </div>
          <div className="settings-document-list">
            {activeDocumentGroups.map((group) => (
              <section className="settings-document-group" key={group.id}>
                {group.label ? (
                  <div className="settings-document-group-label">
                    <strong>{group.label}</strong>
                    <small>{group.description}</small>
                  </div>
                ) : null}
                <div className="settings-document-group-items">
                  {group.documents.map((item) => {
                    const ItemIcon = documentIcon(item);
                    const active = item.id === activeDocumentId;
                    return (
                      <button
                        className={`settings-document-button${active ? " is-active" : ""}`}
                        key={item.id}
                        type="button"
                        title={`${item.description}\n${item.displayPath}`}
                        aria-pressed={active}
                        onClick={() => selectDocument(item.id)}
                      >
                        <ItemIcon size={15} aria-hidden="true" />
                        <span>
                          <strong>{item.label}</strong>
                          <small>{item.displayPath}</small>
                        </span>
                        <span
                          className={`settings-file-state${item.exists ? " is-present" : ""}`}
                        >
                          {item.exists ? "已存在" : "待创建"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>

        <footer className="settings-sidebar-footer">
          <span>
            <span className="settings-status-pip" aria-hidden="true" />{" "}
            {catalog.platform}
          </span>
          <span>{catalog.cwd}</span>
        </footer>
      </aside>

      <main className="settings-editor-pane">
        <header className="settings-editor-header">
          <div className="settings-editor-heading">
            <div className="settings-eyebrow">
              {activeTool?.label ?? "配置"}
            </div>
            <h1>{visibleDocument?.label ?? "选择配置文件"}</h1>
            {visibleDocument ? (
              <p className="settings-document-description">
                {visibleDocument.description}
              </p>
            ) : null}
            {visibleDocument ? (
              <div className="settings-path" title={visibleDocument.path}>
                <SourceIcon size={14} aria-hidden="true" />
                <span>{visibleDocument.displayPath}</span>
              </div>
            ) : null}
          </div>
          <div className="settings-header-actions">
            {notice ? (
              <span className="settings-notice" role="status">
                <CheckCircle2 size={15} aria-hidden="true" />
                {notice}
              </span>
            ) : null}
            <button
              className={`settings-button settings-button--catalog${modelCatalogOpen ? " is-active" : ""}`}
              type="button"
              aria-controls="settings-model-catalog"
              aria-expanded={modelCatalogOpen}
              title="查询模型能力、上下文、价格并生成配置片段"
              onPointerEnter={() => void loadModelCatalogPanel()}
              onFocus={() => void loadModelCatalogPanel()}
              onClick={() => setModelCatalogOpen((current) => !current)}
            >
              <Database size={16} aria-hidden="true" />
              <span>模型目录</span>
            </button>
            <button
              className="settings-icon-button"
              type="button"
              title="从磁盘重新载入"
              aria-label="从磁盘重新载入"
              disabled={!visibleDocument || documentLoading || saving}
              onClick={() => void reloadDocument()}
            >
              <RefreshCw
                size={17}
                className={documentLoading ? "settings-spin" : ""}
              />
            </button>
            <button
              className="settings-icon-button"
              type="button"
              title="撤销本次编辑"
              aria-label="撤销本次编辑"
              disabled={!dirty || saving}
              onClick={resetBuffer}
            >
              <RotateCcw size={17} />
            </button>
            <button
              className="settings-button settings-button--primary"
              type="button"
              title="自动格式化并保存"
              disabled={
                !dirty || validationPending || !validation?.valid || saving
              }
              onClick={() => void handleSave()}
            >
              {saving ? (
                <LoaderCircle size={16} className="settings-spin" />
              ) : (
                <Save size={16} />
              )}
              保存
            </button>
          </div>
        </header>

        <div className="settings-mobile-file-picker">
          <label htmlFor="settings-document-select">当前文件</label>
          <select
            id="settings-document-select"
            value={activeDocumentId ?? ""}
            onChange={(event) => selectDocument(event.target.value)}
          >
            {activeTool?.documents.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {SOURCE_LABELS[item.source]}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <div
            className={`settings-message settings-message--error${conflict ? " is-conflict" : ""}`}
            role="alert"
          >
            <AlertTriangle size={17} aria-hidden="true" />
            <span>{error}</span>
            {conflict ? (
              <button
                type="button"
                className="settings-message-action"
                onClick={() => void reloadDocument()}
              >
                重新载入
              </button>
            ) : null}
          </div>
        ) : null}

        {visibleDocument ? (
          <section
            className="settings-editor"
            aria-label={`${visibleDocument.label} 编辑器`}
          >
            <div className="settings-editor-toolbar">
              <div className="settings-file-meta">
                <span className="settings-format-badge">
                  <FormatIcon size={14} aria-hidden="true" />
                  {visibleDocument.format.toUpperCase()}
                </span>
                <span
                  className={`settings-presence${visibleDocument.exists ? " is-present" : ""}`}
                >
                  <span className="settings-presence-dot" aria-hidden="true" />
                  {visibleDocument.exists ? "磁盘文件" : "待创建"}
                </span>
                {visibleDocument.sensitive ? (
                  <span
                    className="settings-sensitive"
                    title="文件可能包含密钥或端点"
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    可能含凭据
                  </span>
                ) : null}
              </div>
              <div
                className={`settings-validation settings-validation--${validation?.valid ? "valid" : "invalid"}`}
              >
                {validationPending ? (
                  <LoaderCircle
                    size={14}
                    className="settings-spin"
                    aria-hidden="true"
                  />
                ) : validation?.valid ? (
                  <CheckCircle2 size={14} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={14} aria-hidden="true" />
                )}
                {validationLabel(validation, validationPending)}
              </div>
            </div>

            <div className="settings-code-editor">
              <ConfigCodeEditor
                key={visibleDocument.id}
                value={content}
                format={visibleDocument.format}
                readOnly={documentLoading || saving}
                validation={validation}
                ariaLabel={`${visibleDocument.label} 内容`}
                onChange={handleEditorChange}
              />
            </div>

            <footer className="settings-editor-footer">
              <span>
                {lineCount} 行 · {formatBytes(contentSize)}
              </span>
              <span className={dirty ? "settings-dirty-indicator" : ""}>
                {dirty
                  ? "未保存"
                  : `最后读取 ${formatBytes(visibleDocument.size)}`}
              </span>
              {validation?.valid === false && validation.error ? (
                <span className="settings-validation-detail">
                  {validation.error.line
                    ? `第 ${validation.error.line} 行${validation.error.column ? `，第 ${validation.error.column} 列` : ""} · `
                    : ""}
                  {validation.error.message}
                </span>
              ) : null}
            </footer>
          </section>
        ) : (
          <div className="settings-empty-editor">
            <FileJson size={28} aria-hidden="true" />
            <span>
              {documentLoading ? "正在读取文件" : "从左侧选择一个配置文件"}
            </span>
          </div>
        )}
      </main>

      {modelCatalogOpen ? (
        <Suspense
          fallback={
            <aside
              id="settings-model-catalog"
              className="settings-model-catalog settings-model-catalog--loading"
              aria-label="正在加载模型目录"
            >
              <LoaderCircle className="settings-spin" aria-hidden="true" />
              <span>正在加载模型目录</span>
            </aside>
          }
        >
          <LazyModelCatalogPanel
            currentDocument={visibleDocument}
            onClose={closeModelCatalog}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
