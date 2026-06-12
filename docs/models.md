# xling models

快速查询某个 OpenAI 兼容渠道支持哪些模型。

## 用途

通过调用渠道的 `/v1/models` 接口,列出它暴露的所有模型 ID。**纯查询工具**:不读写任何配置文件,也不影响 xling 的 provider 列表。

适用场景:
- 添加新渠道前,先探测它支持什么模型
- 验证 API key 是否有效
- 快速对比不同渠道的模型差异

## 用法

### 交互式输入(推荐)

直接运行命令,依次输入 URL 和 API key(key 输入时回显被隐藏):

```bash
xling models
# Provider base URL: https://api.openai.com/v1
# API key: ********
```

### 使用 flag 直传

```bash
# 基础用法
xling models --url https://api.openai.com/v1 --key sk-xxx

# 关键词过滤
xling models -u https://openrouter.ai/api/v1 -k sk-xxx --filter claude

# JSON 输出(方便脚本解析)
xling models -u https://api.openai.com/v1 -k sk-xxx --json
```

## URL 智能补全

命令会自动补全 URL,以下写法都能正确识别:

| 你输入的 | 实际请求 |
|---------|---------|
| `https://api.openai.com/v1` | `https://api.openai.com/v1/models` |
| `https://api.openai.com/v1/` | `https://api.openai.com/v1/models` |
| `https://api.openai.com/v1/models` | `https://api.openai.com/v1/models` |
| `https://api.example.com` | `https://api.example.com/v1/models` |

逻辑:
- 已经指向 `/models` → 保持不变
- 以 `/v1`、`/v2` 等版本号结尾 → 追加 `/models`
- 其他情况 → 追加 `/v1/models`

## 输出格式

### 默认(列表)

```
gpt-3.5-turbo
gpt-4
gpt-4-turbo

3 models
```

### 带过滤

```bash
xling models -u https://openrouter.ai/api/v1 -k sk-xxx --filter claude
```

```
anthropic/claude-3-opus
anthropic/claude-3-sonnet
anthropic/claude-3-haiku

3 of 127 models
```

### JSON 格式

```bash
xling models -u https://api.openai.com/v1 -k sk-xxx --json
```

```json
{
  "endpoint": "https://api.openai.com/v1/models",
  "count": 3,
  "models": [
    { "id": "gpt-3.5-turbo", "ownedBy": "openai", "created": 1677610602 },
    { "id": "gpt-4" },
    { "id": "gpt-4-turbo" }
  ]
}
```

## Flags

| Flag | 简写 | 说明 | 必填 |
|------|------|------|------|
| `--url` | `-u` | 渠道 base URL(如 `https://api.openai.com/v1`) | 否(交互式输入) |
| `--key` | `-k` | API key | 否(交互式输入,回显隐藏) |
| `--filter` | `-f` | 关键词过滤(大小写不敏感) | 否 |
| `--json` | | 输出 JSON 而非列表 | 否 |

## 常见问题

### 1. 某些渠道不支持 `/v1/models`

部分自建或非标准渠道可能没实现这个接口。命令会报错:

```
Provider returned 404 Not Found for https://custom.api/v1/models.
The provider may not implement the /v1/models endpoint.
```

这是正常现象,建议查看渠道文档手动确认支持的模型列表。

### 2. API key 错误

```
Provider returned 401 Unauthorized for https://api.openai.com/v1/models.
```

检查:
- API key 是否正确(拼写、有效期)
- 是否有权限访问 `/v1/models`(部分渠道对 key 做了细粒度权限控制)

### 3. 不需要 key 的渠道怎么办?

直接回车跳过 key 输入,或 flag 模式下只传 `--url`:

```bash
xling models --url https://public.api/v1
```

命令不会在请求中加 `Authorization` 头。

## 与 xling 配置的关系

**完全独立**。这个命令:
- ✅ 查询任意渠道的模型
- ❌ 不读取 `~/.config/xling` 的 provider 配置
- ❌ 不修改配置文件
- ❌ 不影响 `xling p` / `xling proxy` 的路由

如果想把探测到的模型加入配置,需要手动编辑 `~/.config/xling/config.json`,或用 `xling settings:set`(如果后续实现了 `settings:add-provider`,可以自动落库)。

## 示例工作流

### 场景:添加一个新渠道

1. **探测模型**:

```bash
xling models
# Provider base URL: https://api.siliconflow.cn/v1
# API key: sk-xxx
```

输出:

```
deepseek-chat
qwen-turbo
yi-large
...
15 models
```

2. **手动写入配置** (`~/.config/xling/config.json`):

```json
{
  "providers": [
    {
      "name": "siliconflow",
      "baseUrl": "https://api.siliconflow.cn/v1",
      "apiKey": "sk-xxx",
      "models": ["deepseek-chat", "qwen-turbo", "yi-large"]
    }
  ]
}
```

3. **测试路由**:

```bash
xling p -m deepseek-chat "你好"
```

---

**提示**:如果你经常需要探测→落库的流程,可以提 issue 要求实现 `xling settings:add-provider --probe`,自动把探测结果写入配置。
