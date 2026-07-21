import {
  BrainCircuit,
  Braces,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Copy,
  Database,
  ExternalLink,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  ModelCatalogCapability,
  ModelCatalogEntry,
  ModelCatalogPage,
  ModelCatalogSort,
  SettingsUiDocumentSummary,
} from "@/domain/types.ts";
import { fetchModelCatalog } from "./api.ts";
import { createModelConfigSnippet } from "./modelSnippets.ts";

const PAGE_SIZE = 36;

const CAPABILITY_OPTIONS: Array<{
  id: ModelCatalogCapability;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "reasoning", label: "推理", icon: BrainCircuit },
  { id: "tool-call", label: "工具", icon: Wrench },
  { id: "structured-output", label: "结构化", icon: Braces },
  { id: "image-input", label: "图片", icon: ImageIcon },
  { id: "open-weights", label: "开放权重", icon: ShieldCheck },
];

const SORT_OPTIONS: Array<{ value: ModelCatalogSort; label: string }> = [
  { value: "updated", label: "最近更新" },
  { value: "name", label: "名称" },
  { value: "context", label: "上下文" },
];

interface ModelCatalogPanelProps {
  currentDocument: SettingsUiDocumentSummary | null;
  onClose: () => void;
}

function formatInteger(value?: number): string {
  return value === undefined ? "—" : value.toLocaleString("zh-CN");
}

function formatPrice(value?: number): string {
  if (value === undefined) return "—";
  return `$${value.toLocaleString("en-US", {
    maximumFractionDigits: 6,
  })}`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: "UTC",
      }).format(date);
}

function formatFetchedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function supportsImage(model: ModelCatalogEntry): boolean {
  return model.modalities.input.includes("image");
}

function capabilityBadges(model: ModelCatalogEntry) {
  return [
    ...(model.reasoning ? ["推理"] : []),
    ...(model.toolCall ? ["工具调用"] : []),
    ...(model.structuredOutput ? ["结构化输出"] : []),
    ...(supportsImage(model) ? ["图片输入"] : []),
    ...(model.openWeights ? ["开放权重"] : []),
  ];
}

function reasoningOptionLabel(model: ModelCatalogEntry): string | null {
  const option = model.reasoningOptions[0];
  if (!option) return null;
  if (option.type === "toggle") return "开关模式";
  if (option.type === "effort") {
    return option.values?.length
      ? `强度：${option.values.join(" / ")}`
      : "可调推理强度";
  }
  const range = [
    option.min === undefined ? null : `最少 ${formatInteger(option.min)}`,
    option.max === undefined ? null : `最多 ${formatInteger(option.max)}`,
  ]
    .filter(Boolean)
    .join("，");
  return range ? `思考预算：${range}` : "Token 预算模式";
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function ModelCatalogPanel({
  currentDocument,
  onClose,
}: ModelCatalogPanelProps) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [provider, setProvider] = useState("");
  const [sort, setSort] = useState<ModelCatalogSort>("updated");
  const [capabilities, setCapabilities] = useState<ModelCatalogCapability[]>(
    [],
  );
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ModelCatalogPage | null>(null);
  const [selected, setSelected] = useState<ModelCatalogEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"id" | "snippet" | null>(null);
  const requestController = useRef<AbortController | null>(null);
  const copyTimer = useRef<number | null>(null);

  const requestCatalog = useCallback(
    async (refresh = false) => {
      requestController.current?.abort();
      const controller = new AbortController();
      requestController.current = controller;
      setLoading(true);
      setRefreshing(refresh);
      setError(null);
      try {
        const next = await fetchModelCatalog({
          query: deferredQuery,
          provider,
          capabilities,
          sort,
          page,
          pageSize: PAGE_SIZE,
          refresh,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        startTransition(() => {
          setResult(next);
          setSelected((current) => {
            const retained = current
              ? next.models.find((model) => model.key === current.key)
              : undefined;
            return retained ?? next.models[0] ?? null;
          });
        });
      } catch (caught) {
        if (!controller.signal.aborted && !isAbortError(caught)) {
          setError(
            caught instanceof Error ? caught.message : "无法读取模型目录。",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [capabilities, deferredQuery, page, provider, sort],
  );

  useEffect(() => {
    void requestCatalog();
    return () => requestController.current?.abort();
  }, [requestCatalog]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const snippet = useMemo(
    () =>
      selected ? createModelConfigSnippet(selected, currentDocument) : null,
    [currentDocument, selected],
  );
  const badges = useMemo(
    () => (selected ? capabilityBadges(selected) : []),
    [selected],
  );
  const reasoningLabel = selected ? reasoningOptionLabel(selected) : null;

  const copyText = async (
    value: string,
    target: "id" | "snippet",
  ): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(target);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setError("浏览器拒绝访问剪贴板，请手动选择文本复制。");
    }
  };

  const updateProvider = (value: string) => {
    setProvider(value);
    setPage(1);
  };

  const updateSort = (value: ModelCatalogSort) => {
    setSort(value);
    setPage(1);
  };

  const toggleCapability = (capability: ModelCatalogCapability) => {
    setCapabilities((current) =>
      current.includes(capability)
        ? current.filter((item) => item !== capability)
        : [...current, capability],
    );
    setPage(1);
  };

  return (
    <aside
      id="settings-model-catalog"
      className="settings-model-catalog"
      aria-label="AI SDK 模型目录"
    >
      <header className="settings-model-catalog-header">
        <div className="settings-model-catalog-title">
          <span className="settings-model-catalog-mark" aria-hidden="true">
            <Database size={17} />
          </span>
          <div>
            <strong>模型目录</strong>
            <span>AI SDK · models.dev</span>
          </div>
        </div>
        <div className="settings-model-catalog-actions">
          <button
            type="button"
            className="settings-icon-button"
            title="重新验证远端目录"
            aria-label="重新验证远端模型目录"
            disabled={refreshing}
            onClick={() => void requestCatalog(true)}
          >
            <RefreshCw
              size={16}
              className={refreshing ? "settings-spin" : ""}
            />
          </button>
          <button
            type="button"
            className="settings-icon-button"
            title="关闭模型目录"
            aria-label="关闭模型目录"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>
      </header>

      <div className="settings-model-controls">
        <label className="settings-model-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="搜索模型、Provider 或能力描述"
            aria-label="搜索模型"
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setQuery("");
                setPage(1);
              }}
            >
              <X size={14} />
            </button>
          ) : null}
        </label>

        <div className="settings-model-selects">
          <label>
            <span>Provider</span>
            <select
              value={provider}
              onChange={(event) => updateProvider(event.target.value)}
            >
              <option value="">全部 Provider</option>
              {(result?.providers ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.modelCount}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>排序</span>
            <select
              value={sort}
              onChange={(event) =>
                updateSort(event.target.value as ModelCatalogSort)
              }
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="settings-model-filters" aria-label="模型能力筛选">
          {CAPABILITY_OPTIONS.map((option) => {
            const active = capabilities.includes(option.id);
            const Icon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                className={active ? "is-active" : ""}
                aria-pressed={active}
                onClick={() => toggleCapability(option.id)}
              >
                <Icon size={13} aria-hidden="true" />
                {option.label}
              </button>
            );
          })}
        </div>

        {result ? (
          <div className="settings-model-source">
            <span className={result.source.stale ? "is-stale" : ""}>
              <span aria-hidden="true" />
              {result.source.stale ? "缓存数据" : "目录已同步"}
            </span>
            <span>{formatFetchedAt(result.source.fetchedAt)}</span>
            <span>
              {result.catalogProviderCount} Providers ·{" "}
              {result.catalogModelCount}
              {" Models"}
            </span>
          </div>
        ) : null}
      </div>

      <div className="settings-model-catalog-body">
        <section className="settings-model-results" aria-label="模型搜索结果">
          <header>
            <strong>{result ? `${result.total} 个结果` : "正在读取"}</strong>
            {loading && result ? (
              <LoaderCircle
                size={14}
                className="settings-spin"
                aria-label="正在更新结果"
              />
            ) : null}
          </header>

          {error ? (
            <div className="settings-model-inline-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => void requestCatalog()}>
                重试
              </button>
            </div>
          ) : null}

          {loading && !result ? (
            <div className="settings-model-loading">
              <LoaderCircle className="settings-spin" aria-hidden="true" />
              <span>正在按需加载 models.dev</span>
            </div>
          ) : result?.models.length ? (
            <div
              className="settings-model-list"
              role="listbox"
              aria-label="模型列表"
              aria-busy={loading}
            >
              {result.models.map((model) => {
                const active = selected?.key === model.key;
                return (
                  <button
                    key={model.key}
                    type="button"
                    className={`settings-model-row${active ? " is-active" : ""}`}
                    role="option"
                    aria-selected={active}
                    onClick={() => setSelected(model)}
                  >
                    <span className="settings-model-row-provider">
                      {model.provider.name}
                    </span>
                    <strong>{model.name}</strong>
                    <code>{model.id}</code>
                    <span className="settings-model-row-facts">
                      <span>上下文 {formatInteger(model.limit.context)}</span>
                      <span>输出 {formatInteger(model.limit.output)}</span>
                      {model.cost?.input !== undefined ? (
                        <span>输入 {formatPrice(model.cost.input)}</span>
                      ) : null}
                    </span>
                    <span className="settings-model-row-icons">
                      {model.reasoning ? (
                        <BrainCircuit size={13} aria-label="支持推理" />
                      ) : null}
                      {model.toolCall ? (
                        <Wrench size={13} aria-label="支持工具调用" />
                      ) : null}
                      {supportsImage(model) ? (
                        <ImageIcon size={13} aria-label="支持图片输入" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : result ? (
            <div className="settings-model-empty">
              <Search size={22} aria-hidden="true" />
              <strong>没有匹配模型</strong>
              <span>减少筛选条件或换一个关键词。</span>
            </div>
          ) : null}

          {result && result.pageCount > 1 ? (
            <footer className="settings-model-pagination">
              <button
                type="button"
                aria-label="上一页"
                disabled={result.page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                <ChevronLeft size={15} />
              </button>
              <span>
                {result.page} / {result.pageCount}
              </span>
              <button
                type="button"
                aria-label="下一页"
                disabled={result.page >= result.pageCount || loading}
                onClick={() =>
                  setPage((current) => Math.min(result.pageCount, current + 1))
                }
              >
                <ChevronRight size={15} />
              </button>
            </footer>
          ) : null}
        </section>

        <section className="settings-model-detail" aria-label="模型详情">
          {selected ? (
            <div className="settings-model-detail-scroll">
              <header className="settings-model-detail-heading">
                <div>
                  <span>{selected.provider.name}</span>
                  <h3>{selected.name}</h3>
                  <code>{selected.id}</code>
                </div>
                <button
                  type="button"
                  className="settings-model-copy-button"
                  onClick={() => void copyText(selected.id, "id")}
                >
                  {copied === "id" ? <Check size={14} /> : <Copy size={14} />}
                  {copied === "id" ? "已复制" : "复制 ID"}
                </button>
              </header>

              {selected.description ? (
                <p className="settings-model-description">
                  {selected.description}
                </p>
              ) : null}

              <dl className="settings-model-facts-grid">
                <div>
                  <dt>上下文</dt>
                  <dd>{formatInteger(selected.limit.context)}</dd>
                </div>
                <div>
                  <dt>最大输入</dt>
                  <dd>{formatInteger(selected.limit.input)}</dd>
                </div>
                <div>
                  <dt>最大输出</dt>
                  <dd>{formatInteger(selected.limit.output)}</dd>
                </div>
                <div>
                  <dt>知识截止</dt>
                  <dd>{selected.knowledge ?? "—"}</dd>
                </div>
              </dl>

              {badges.length > 0 ? (
                <div className="settings-model-badges">
                  {badges.map((badge) => (
                    <span key={badge}>{badge}</span>
                  ))}
                </div>
              ) : null}

              <div className="settings-model-detail-section">
                <h4>
                  <Sparkles size={14} aria-hidden="true" /> 能力与模态
                </h4>
                <dl className="settings-model-data-list">
                  <div>
                    <dt>输入</dt>
                    <dd>{selected.modalities.input.join(" · ") || "—"}</dd>
                  </div>
                  <div>
                    <dt>输出</dt>
                    <dd>{selected.modalities.output.join(" · ") || "—"}</dd>
                  </div>
                  <div>
                    <dt>推理控制</dt>
                    <dd>
                      {reasoningLabel ??
                        (selected.reasoning ? "支持" : "不支持")}
                    </dd>
                  </div>
                  <div>
                    <dt>温度参数</dt>
                    <dd>
                      {selected.temperature === undefined
                        ? "未知"
                        : selected.temperature
                          ? "支持"
                          : "不支持"}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="settings-model-detail-section">
                <h4>
                  <CircleDollarSign size={14} aria-hidden="true" /> 参考价格
                  <small>美元 / 100 万 tokens</small>
                </h4>
                <dl className="settings-model-data-list settings-model-price-list">
                  <div>
                    <dt>输入</dt>
                    <dd>{formatPrice(selected.cost?.input)}</dd>
                  </div>
                  <div>
                    <dt>输出</dt>
                    <dd>{formatPrice(selected.cost?.output)}</dd>
                  </div>
                  <div>
                    <dt>缓存读取</dt>
                    <dd>{formatPrice(selected.cost?.cacheRead)}</dd>
                  </div>
                  <div>
                    <dt>缓存写入</dt>
                    <dd>{formatPrice(selected.cost?.cacheWrite)}</dd>
                  </div>
                </dl>
                {selected.cost?.tiers?.length ? (
                  <p className="settings-model-tier-note">
                    含 {selected.cost.tiers.length} 档长上下文价格；复制到 Pi 或
                    ZCode 时会保留阈值。
                  </p>
                ) : null}
              </div>

              <div className="settings-model-detail-section">
                <h4>发布信息</h4>
                <dl className="settings-model-data-list">
                  <div>
                    <dt>模型家族</dt>
                    <dd>{selected.family ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>发布日期</dt>
                    <dd>{formatDate(selected.releaseDate)}</dd>
                  </div>
                  <div>
                    <dt>目录更新</dt>
                    <dd>{formatDate(selected.lastUpdated)}</dd>
                  </div>
                  <div>
                    <dt>状态</dt>
                    <dd>{selected.status ?? "active"}</dd>
                  </div>
                </dl>
              </div>

              <div className="settings-model-provider-info">
                <div>
                  <strong>{selected.provider.name}</strong>
                  <code>{selected.provider.npm ?? selected.provider.id}</code>
                  {selected.provider.api ? (
                    <code title={selected.provider.api}>
                      API {selected.provider.api}
                    </code>
                  ) : null}
                  {selected.provider.env.length > 0 ? (
                    <code title={selected.provider.env.join(", ")}>
                      ENV {selected.provider.env.join(" · ")}
                    </code>
                  ) : null}
                </div>
                {selected.provider.doc ? (
                  <a
                    href={selected.provider.doc}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Provider 文档
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              {snippet ? (
                <div className="settings-model-snippet">
                  <header>
                    <div>
                      <strong>{snippet.title}</strong>
                      <span>
                        {currentDocument?.label ?? "尚未选择配置文件"}
                      </span>
                    </div>
                    {snippet.applicable && snippet.content ? (
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(snippet.content ?? "", "snippet")
                        }
                      >
                        {copied === "snippet" ? (
                          <Check size={14} />
                        ) : (
                          <Copy size={14} />
                        )}
                        {copied === "snippet" ? "已复制" : "复制片段"}
                      </button>
                    ) : null}
                  </header>
                  <p>{snippet.note}</p>
                  {snippet.content ? (
                    <pre data-format={snippet.format}>
                      <code>{snippet.content}</code>
                    </pre>
                  ) : null}
                </div>
              ) : null}

              <p className="settings-model-disclaimer">
                models.dev
                是聚合目录；模型限制与价格可能变化，关键上线配置请再核对
                Provider 官方文档。
              </p>
            </div>
          ) : (
            <div className="settings-model-detail-empty">
              <Database size={24} aria-hidden="true" />
              <span>选择一个模型查看详细数据与配置片段。</span>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
