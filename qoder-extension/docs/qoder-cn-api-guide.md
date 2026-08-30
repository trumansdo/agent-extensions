# Qoder CN CLI 模型对接开发文档

> **版本基准**：`@qodercn-ai/qoderclicn@1.1.34`（源码逆向分析）+ `docs.qoder.cn` 官方文档（2026-08 抓取）
> **用途**：个人自用，为 pi-agent / DeepSeek harness 等 agent 工具自建 Qoder CN 模型适配层
> **核心结论**：底层是 **OpenAI Chat Completions 兼容协议的超集**（HTTP + JSON + SSE），非阿里私有协议；gRPC/protobuf 仅为备用通道

---

## 目录

1. [架构总览](#1-架构总览)
2. [PAT 认证流程](#2-pat-认证流程)
3. [VPC 企业专属版端点](#3-vpc-企业专属版端点)
4. [Chat Completions API 对接细节](#4-chat-completions-api-对接细节)
5. [HTTP Header 标识（风控指纹）](#5-http-header-标识风控指纹)
6. [适配层参考实现](#6-适配层参考实现)
7. [为什么不用官方对接路径](#7-为什么不用官方对接路径)
8. [服务条款合规分析](#8-服务条款合规分析)

---

## 1. 架构总览

```
┌──────────────┐   ①PAT exchange    ┌─────────────────────┐   ③chat/completions
│ 你的适配层    │ ──────────────────▶ │ OpenAPI 网关         │ ──────────────────▶ ┌──────────────┐
│ (自建 agent) │ ◀────────────────── │ openapi.qoder.com.cn │ ◀────────────────── │ 模型推理网关  │
└──────────────┘   短期Bearer token  └─────────────────────┘   SSE (OpenAI chunk) │ api2-v2.qoder.sh
        │                                                                              └──────────────┘
        │ ② 缓存 token（有 TTL，过期重换）                                                     ▲
        └──────────────────────────────── VPC 企业版时全部域名替换为专属域 ──────────────────────┘
```

**两条通道**：

| 通道 | 协议 | 说明 |
|:--|:--|:--|
| **HTTP（主）** | JSON + SSE | 标准 OpenAI 格式，**本文档全部基于此通道** |
| gRPC（备） | protobuf (`proto/chat.proto`, `service ChatService`) | 代理不兼容 grpc-js 时 CLI 自动降级 HTTP；proto 注释原文 *"Chat completion request matching OpenAI-compatible API"* |

**域名体系**（生产环境）：

| 用途 | 国际版 | CN 版 |
|:--|:--|:--|
| OpenAPI 网关（认证/配额/用户） | `openapi.qoder.sh` | `openapi.qoder.com.cn` |
| 模型推理（chat completions） | `api2-v2.qoder.sh` | 同域（可用 `QODER_MODEL_SERVER_HOST` 覆盖） |
| VPC 专属域 | — | `abc.yyy.qoder.com.cn` 形态（见 §3） |

---

## 2. PAT 认证流程

### 2.1 PAT 申请与注入

- **申请页**：`https://qoder.cn/account/integrations`（CN 版，登录后创建）
- **环境变量**（CN 版）：`QODERCN_PERSONAL_ACCESS_TOKEN`（官方文档确认；源码前缀逻辑 `_F = isCN ? "QODERCN_" : "QODER_"`，国际版为 `QODER_PAT`）
- **配置目录**：`QODERCN_CONFIG_DIR`，默认 `~/.qoder-cn`
- PAT 优先级高于 `/login` 浏览器登录凭据

### 2.2 PAT → 短期 token 交换（`exchangePersonalToken`）

PAT **不能直接调 chat 接口**，必须先换取短期 Bearer token：

```http
POST https://openapi.qoder.com.cn/api/v1/jobToken/exchange
Content-Type: application/json
Accept: application/json
User-Agent: qoder/1.1.34

{"personal_token": "<你的PAT>"}
```

**响应**（字段名多态，按序取第一个存在的）：

```json
{
  "token": "...",                        // 或 device_token / access_token
  "refresh_token": "...",
  "expires_at": 1756000000,              // 或 expire_time
  "refresh_token_expires_at": 1758000000
}
```

**缓存结构**（CLI 持久化凭据字段，指纹 = sha256(JSON.stringify(结构))）：

```json
{
  "uid": "...",
  "login_method": "token",
  "access_token": "...",
  "security_oauth_token": "...",
  "refresh_token": "...",
  "expire_time": ...,
  "refresh_token_expire_time": ...,
  "personal_access_token": "..."
}
```

> `login_method` 源码实际取值：`"token"`（PAT 登录）/ `"browser"`（设备码）/ `"job-token"`（jobToken）。
> 注意区分另一层概念 `authType`（枚举 `GS`：`"qoder-browser"` / `"qoder-pat"`），用于内容生成器配置，检测环境变量是否注入 PAT。

**响应字段解析链（源码还原）**：

```js
token                   = sk(n, ["token", "device_token", "access_token"])   // 取第一个存在
refreshToken            = sk(n, ["refresh_token", "refreshToken"])
expireTimeS             = WV(expires_at ?? expiresAt) ?? YV(expire_time) ?? YV(expireTime)
                          ?? z$A(expires_in)        // 相对秒数兑底：now + expires_in
refreshTokenExpireTimeS = 同理（refresh_token_expires_at / refresh_token_expire_time / refresh_token_expires_in）
```

**有效 token 选择逻辑**（`HCo` 函数）：`security_oauth_token ?? access_token`

### 2.3 刷新策略（`refreshStrategy = "pat"`）

token 过期后**不是用 refresh_token 续期，而是用 PAT 重走 exchange**：

```
PAT 来源优先级：process.env[QODERCN_PERSONAL_ACCESS_TOKEN] ?? 缓存中的 personal_access_token
→ POST /api/v1/jobToken/exchange → 覆盖缓存
```

### 2.4 完整登录时序（`loginWithPAT`）

```
beginLoginOperation（登录互斥守卫，epoch+AbortSignal）
→ 快照旧状态（回滚用）→ 停止 refresh/dataPolicy/enterprisePlugins 轮询
→ exchangePersonalToken（PAT → 短期 token）
→ fetchAuthStatus（userinfo + 组织标签）
→ 组装 cachedUserInfo（login_method:"token"，双 token 字段同值）
→ syncEndpointAfterLogin（同步端点，VPC 场景关键）
→ regenerateRuntimeFields（WASM 生成 encrypt_user_info/key）
→ createWasmContext → fetchAndApplyDataPolicy（拉取数据策略）
→ authSource = persist ? "local" : "external"；refreshStrategy = "pat"
→ persist 时指纹化写盘 saveCredentialStore
→ 重启三个轮询（dataPolicy 15min / enterprisePlugins / refreshTimer）
→ notifyAuthStateChanged({reason:"loginWithPAT"})
```

失败回滚：`resetFailedLoginTransition("pat")` + 清理匹配指纹的凭据；非 transition 模式恢复快照并重建 WASM 上下文。

**各方法实现细节见 §2.6（源码逆向）。**

### 2.5 其他认证/网关端点（备用）

| 端点 | 方法 | 用途 |
|:--|:--|:--|
| `/api/v1/serviceToken/exchange` | POST | OAuth2 client_credentials 风格服务令牌：`{grant_type:"client_credentials", audience:"qoder", scope:..., ttl_seconds:3600}` |
| `/api/v1/jobToken/refresh` | POST | jobToken 刷新 |
| `/api/v1/deviceToken/poll` | POST | 设备码登录轮询 |
| `/api/v1/userinfo` | GET | 用户信息 |
| `/api/v2/quota/usage` | GET | 配额用量 |
| `/api/v2/user/plan` | GET | 订阅计划 |
| `/api/v4/service/region/endpoints` | GET | 区域端点下发（域名解析用） |

### 2.6 loginWithPAT 内部方法细节（源码逆向）

> 以下为 bundle 内混淆名与还原逻辑，字节偏移基于 `bundle/qoderclicn.js`（v1.1.34）。

#### 2.6.1 `beginLoginOperation(reason, signal)` — 登录操作守卫

```js
// @22227179
async beginLoginOperation(A /*reason*/, e /*external signal*/) {
  // 1. abort 所有旧登录操作（"superseded by a newer login"）
  // 2. t = beginAuthTransition(A)   → authEpoch++
  // 3. 新 AbortController，合并外部信号：
  //    r = e ? AbortSignal.any([i.signal, e]) : i.signal
  return { epoch: t, operationId: vor() /*uuid*/, signal: r, finish() };
}
// assertLoginOperationCurrent(op): op.signal.aborted || op.epoch !== this.authEpoch → 抛错（防陈旧登录写入）
```

**作用**：并发登录互斥 + 陈旧操作失效。适配层单线程顺序登录可忽略。

#### 2.6.2 `syncEndpointAfterLogin(token, reason)` — 端点同步触发器

```js
// AuthManager 方法
syncEndpointAfterLogin(A /*token*/, e /*reason*/) {
  let t = A?.trim();
  t && (
    U_(t),                          // ① 记录全局 deviceToken
    ZfA({ deviceToken: t, force: !0 }),  // ② 异步触发 V4 端点同步
    C.debug(`[auth] V4 endpoint sync scheduled after ${e}`)
  );
}

// ① U_ @18780073：设全局当前 deviceToken qfA，代际计数 sZA++（使在途陈旧响应失效）
function U_(A) { let e = A.trim(); e && e !== qfA && (qfA = e, sZA += 1); }

// ② ZfA @18794301：fire-and-forget，P4 = 真正的端点选举
function ZfA(A) { P4(A).catch(() => {}); }
```

**端点选举（`Qja`）内部逻辑**：
- 1s 超时，失败回退缓存/默认端点表（不阻塞登录主流程）
- `region = oL()`；`region !== "auto"` 时跳过选举直接用 `Gl()`
- 否则经 `Ea({operation:"syncEndpointAsync", endpointType:"center", method:"GET", requestClass:"center-election"})` 拉 centerNodes，`parseDecryptedJson` 解密，`configureFallbackIPs` 配置回退 IP
- 陈旧检查：响应到达时 `代际!==KYt || sZA!==快照 || deviceToken!==快照` 则丢弃

**适配层结论**：非 VPC 用户可完全跳过（默认端点表已够用）；VPC 用户直接静态配置 `vpc_endpoint` 即可，无需模拟选举。

#### 2.6.3 `createWasmContext()` — WASM 加密核心（⚠️ 关键发现）

```js
// @22264658
async createWasmContext() {
  let A = await vo();  // CLI 版本号（读包 package.json，缓存）
  this.machineId || (this.machineId = await this.getMachineId());
  DlA(this.machineId, A, JSON.stringify(this.getUserInfoForAuth()));
}

// DlA @440310：WASM 上下文创建
function DlA(A /*machineId*/, e /*cosyVersion=CLI版本*/, t /*userInfoJson*/) {
  let i = Sh();                       // WASM 模块
  if (VF) try { VF.free() } catch {}  // 释放旧上下文
  Nz = { machineId: A, cosyVersion: e, userInfoJson: t };  // 保存参数供重建
  let n = JSON.stringify($E());       // 附加配置
  return VF = new i.QoderContext(A, e, t, n);  // ← Rust/wasm32 编译的加密上下文
}
```

**WASM `QoderContext` 暴露的能力（`iDA` 导出表）**：

| 方法 | 用途 |
|:--|:--|
| `prepareRequest(endpoint, path, method, "auth", body, headers)` | **请求签名**：算出最终 url + 签名 headers（center 端点用） |
| `generate_runtime_auth_fields(json)` | **生成 `encrypt_user_info` + `key`**（写入 cachedUserInfo） |
| `decrypt_server_response(text)` | **解密服务端响应**（center 端点返回加密 JSON） |
| `getContext/hasContext/free` | 上下文生命周期（`__wbg_ptr` 存活检查，死则用 `Nz` 参数重建） |

**输入三元组**：`machineId`（本机标识）+ `cosyVersion`（CLI 版本）+ `userInfoJson`（uid/org 等用户信息）。

#### 2.6.4 `regenerateRuntimeFields()` — 运行时认证字段生成

```js
// @22266328
regenerateRuntimeFields() {
  if (!this.cachedUserInfo) return;
  let A = JSON.stringify({
    uid: this.cachedUserInfo.uid,
    organization_id: this.cachedUserInfo.organization_id,
    organization_tags: this.cachedUserInfo.organization_tags,
    data_policy_agreed: this.cachedUserInfo.data_policy_agreed
  });
  let e = JSON.parse(Sh().generate_runtime_auth_fields(A));  // ← WASM 生成
  this.cachedUserInfo.encrypt_user_info = e.encrypt_user_info;
  this.cachedUserInfo.key = e.key;
}
```

**触发时机**：登录成功后、数据策略更新后、组织标签刷新后。`encrypt_user_info`/`key` 初始值为空串（`loginWithJobToken`/`buildUserInfoFromDeviceToken` 均置 `""`）。

#### 2.6.5 `fetchAndApplyDataPolicy()` — 数据策略拉取（center 端点，WASM 签名）

```js
// @22272294
async fetchAndApplyDataPolicy(A /*{rethrowAuthInvalidation}*/) {
  try {
    let agreed = await fZA();
    if (this.cachedUserInfo) {
      this.cachedUserInfo = { ...this.cachedUserInfo, data_policy_agreed: agreed };
      this.regenerateRuntimeFields();      // 策略变化 → 重新生成运行时字段
      await this.createWasmContext();      // 重建 WASM 上下文
    }
    return true;
  } catch (e) {
    if (A?.rethrowAuthInvalidation && this.isAuthInvalidationError(e)) throw e;
    return false;  // 保留现值，后台轮询重试
  }
}

// fZA @18804193：真正的拉取
async function fZA() {
  if (!lE()) throw ...;                    // 必须 WASM 上下文就绪
  let requestId = dji();                   // uuid
  let center = zg("center");
  // WASM 签名请求（center 端点必须过 WASM）
  let n = gd(ctx => ctx.prepareRequest(center,
    `/api/v2/config/getDataPolicy?requestId=${requestId}&version=2`, "GET", "auth", null, null));
  let r = await Ea({ operation:"getDataPolicy", endpointType:"center", method:"GET",
    path:..., url:n.url, requestId, init:{ method:"GET", headers:fd(n.headers) } });
  let status = (await iS(r)).result?.status;   // iS = parseDecryptedJson（响应也是加密的）
  return status === "AGREE" || status === "NO_RECORD";  // DISAGREE → false
}
```

**后台轮询**（`vRA` 类）：间隔 `9e5ms`=15min，首次延迟 `3e3ms`；`refreshStrategy==="none"`（SDK 模式）时阻塞。

#### 2.6.6 `openApiJsonRequest()` — openapi 网关请求核心（纯 HTTP，无 WASM）

```js
async openApiJsonRequest(A) {
  let base = zg("openapi");
  let headers = { Accept: "application/json", "User-Agent": `qoder/${await vo()}` };
  A.token && (headers.Authorization = `Bearer ${A.token}`);
  A.body !== undefined && (headers["Content-Type"] = "application/json", body = JSON.stringify(A.body));
  let n = await Ea({ operation: A.operation, endpointType: "openapi", method: A.method,
    path: A.path, url: `${base}${A.path}`, init: { method, headers, body, signal } });
  let text = await n.text().catch(() => "");
  if (!n.ok) {
    // 错误消息多态提取：errorMessage | error_message | message | error
    throw new Yl(`${A.operation} failed: ${msg}`, n.status);
  }
  if (text.trim().length === 0) return {};
  return JSON.parse(text);  // 失败抛 Yl
}
```

**重要**：PAT 交换（`/api/v1/jobToken/exchange`）、userinfo 等认证请求走此函数——**普通 Bearer 头，不经过 WASM 签名**。

#### 2.6.7 适配层影响评估（哪些必须模拟）

| 端点类型 | WASM 参与 | 适配层策略 |
|:--|:--|:--|
| openapi 网关（PAT 交换/userinfo/quota） | ❌ 纯 Bearer | ✅ 直接 HTTP 复刻 |
| 推理端点 `api2-v2.qoder.sh`（§4 chat） | ❌ 纯 Bearer | ✅ 直接 HTTP 复刻 |
| center 端点（数据策略/端点选举） | ✅ 签名+解密 | ⏭️ 可跳过（非推理必需） |
| `encrypt_user_info`/`key` 运行时字段 | ✅ WASM 生成 | ⏭️ 初始为空串，chat 请求未携带，可置空 |

**结论**：自建适配层**无需逆向 WASM**——认证与推理全链路均为普通 HTTP；WASM 仅保护 center 管理面（数据策略/端点下发），跳过不影响 chat 功能。

---

## 3. VPC 企业专属版端点

### 3.1 VPC 版是什么

Qoder CN（全家桶）企业 VPC 版 = 阿里云公共云上的**独立实例部署**，购买后获得**专属域名**（创建后不可修改），形如：

```
abc.yyy.qoder.com.cn
```

- 购买入口：`https://qoder.console.aliyun.com/instances/enterprisevpc`（商品 code `lingma_CNenterpriseVPC_public_cn`，起购 50 席位）
- 管理后台：`{专属域名}/organizations/{orgid}/settings`
- CLI 支持版本：**v1.0.32+**

### 3.2 CLI 官方配置方式

```bash
# 方式一：CLI 配置命令（官方文档）
qoderclicn config set vpc_endpoint {VPC专属域名}

# 方式二：环境变量（源码确认，CN 前缀 QODERCN_）
QODERCN_ENV_VPC_ENDPOINT=<专属域名>     # 源码常量 ulA = Yi("VPC_ENDPOINT")
QODERCN_ENV_VPC_ENABLED=true            # 源码常量 TwA = Yi("ENV_VPC_ENABLED")
```

### 3.3 域名构造规则（源码 `T5a` 函数，可复刻核心）

VPC 专属域输入值 `e`（如 `abc.yyy`）按网关类别派生三个域名：

```javascript
switch (category) {
  case "base":    return `https://${e}.${OW}`;           // 例: https://abc.yyy.qoder.com.cn
  case "gateway": return `https://${e}-gateway.${OW}`;   // 例: https://abc.yyy-gateway.qoder.com.cn
  case "openapi": return `https://${e}-openapi.${OW}`;   // 例: https://abc.yyy-openapi.qoder.com.cn
}
// OW = 区域域名后缀（CN 生产为 qoder.com.cn）
```

**输入清洗规则**（`C_` 函数，模拟时需同样处理用户输入）：

- ❌ 拒绝 `http://`、`https://` 前缀
- ❌ 拒绝 IP 直填
- ✅ 若以 `.${OW}` 结尾 → 剥掉后缀
- ✅ 若含 `-openapi` / `-gateway` 后缀 → 一并剥掉（只保留 base 部分）

### 3.4 域名解析优先级（`QKA` 函数）

```
center-override（环境变量 QODERCN_CENTER_ENDPOINT，源码 sGA）
  > server-override（QODERCN_SERVER_ENDPOINT，源码 dlA；或服务端 /api/v4/service/region/endpoints 下发）
    > VPC 实例（QODERCN_ENV_VPC_ENDPOINT）
      > 默认表（openapi.qoder.com.cn / api2-v2.qoder.sh）
```

**VPC 场景下的实际端点**（适配层实现要点）：

| 请求 | VPC 端点 |
|:--|:--|
| PAT exchange / userinfo / quota | `https://{e}-openapi.{OW}/api/v1/jobToken/exchange` 等 |
| chat completions | `https://{e}.{OW}/model/v1/chat/completions`（base 域承担推理）或 `{e}-gateway.{OW}` |

> ⚠️ **注意**：VPC 实例的端点映射以实例控制台展示为准；源码只保证上述派生规则。建议适配层实现 `syncEndpointAfterLogin` 等价逻辑——登录后从 `-openapi` 域拉取 `/api/v4/service/region/endpoints` 动态确认推理域名，而非硬编码。

---

## 4. Chat Completions API 对接细节

### 4.1 端点与请求

```http
POST https://api2-v2.qoder.sh/model/v1/chat/completions
Authorization: Bearer <security_oauth_token>
Content-Type: application/json
Accept: text/event-stream
X-Request-ID: <uuid-v4>        # 每次请求新生成
X-Session-ID: <uuid-v4>        # 会话级，同一会话复用

{
  "model": "qwen3.8-max",
  "messages": [...],                    // 标准 OpenAI 结构，见 4.2
  "stream": true,
  "stream_options": {"include_usage": true},
  "tools": [...],                       // 可选，OpenAI function calling 格式
  "stop": [...],                        // 可选
  "max_tokens": 32000,                  // 或 max_completion_tokens（模型定义用后者）
  "temperature": 0.7,                   // 可选
  "reasoning_effort": "medium",         // 可选，思考强度 NONE~MAX 共 7 档
  "metadata": {                         // ★ Qoder 私有扩展（追踪字段）
    "context": {
      "request_id": "<uuid>",
      "request_set_id": "<uuid>",
      "session_id": "<uuid>",
      "source_session_id": "<uuid>",
      "task_id": "<uuid>",
      "client_type": "cli"              // 客户端类型标识
    }
  }
}
```

> 与标准 OpenAI 的差异：路径多 `/model` 前缀；新增 `metadata.context`（私有追踪）、`reasoning_effort`、`patches`（对话增量补丁）、`custom_model`（BYOK 自定义模型）。**Anthropic 协议不支持。**

### 4.2 messages 结构（`eNc` 序列化函数）

```json
{
  "role": "user|assistant|system|tool",
  "content": "...",
  "name": "...",                        // 可选
  "tool_calls": [...],                  // assistant 消息可选，OpenAI 格式
  "tool_call_id": "...",                // tool 消息必填
  "reasoning_content": "...",           // 可选，DeepSeek 风格思考内容回传
  "reasoning_item": "..."               // 可选
}
```

### 4.3 响应（SSE 流）

标准 OpenAI chunk 格式，`Content-Type: text/event-stream`：

```
data: {"id":"...","choices":[{"delta":{"content":"..."}}],"usage":null}

data: {"choices":[],"usage":{"prompt_tokens":...,"completion_tokens":...}}   # include_usage=true 时末尾

data: [DONE]
```

思考模型输出含 `delta.reasoning_content`（DeepSeek 风格）。

### 4.4 错误处理与重试（源码 `IT`/`F9` 函数）

| HTTP 状态 | 分类 | 重试 |
|:--|:--|:--|
| 401 | auth_error | ❌（触发 PAT 重换流程） |
| 408 | timeout | ✅ |
| 429 | rate_limit | ✅ |
| 5xx | server_error | ✅ |
| 其他 | — | ❌ |

CLI 对 chat 请求最多循环尝试 **2 次**。

### 4.5 内置模型参数

```json
{
  "modelId": "qwen3.8-max",
  "displayName": "Qwen 3.8 Max",
  "contextWindow": 1000000,
  "maxOutputTokens": 32000,
  "capabilities": {"tools": true, "vision": false, "thinking": true},
  "maxTokensField": "max_completion_tokens"
}
```

完整模型清单由服务端动态下发（登录后拉取），`custom_model` 字段支持 BYOK。

### 4.6 特殊 SSE 端点

`/algo/api/v2/service/pro/sse/agent_chat_generation` 与 chat completions 同属需特殊处理的 SSE 端点（CLI 内部 agent 流程使用，一般适配层无需关心）。

---

## 5. HTTP Header 标识（风控指纹）

Qoder 服务端用于识别客户端的技术标识，**自建适配层建议完整保留**：

| Header | 值 | 作用 |
|:--|:--|:--|
| `User-Agent` | `qoder/<版本号>`（如 `qoder/1.1.34`） | ★ 客户端标识，服务端可能校验 |
| `Authorization` | `Bearer <短期token>` | 认证（PAT 不能直连） |
| `X-Request-ID` | uuid-v4 | 请求级追踪 |
| `X-Session-ID` | uuid-v4 | 会话级追踪 |
| `Accept` | `text/event-stream`（chat）/ `application/json`（网关） | 协议协商 |
| `metadata.context.client_type` | `"cli"`（body 内） | 客户端类型，缺失可能触发风控 |

**其他行为指纹**：

- `metadata.context` 全套 UUID（request_id/request_set_id/session_id/source_session_id/task_id）——建议按 CLI 语义填充：request_set_id=会话级、task_id=任务级
- 登录后立即拉取数据策略（`fetchAndApplyDataPolicy`）与端点同步——纯直连 chat 可省略，但行为画像会更像官方 CLI
- 网络代理遵循 `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` 环境变量

---

## 6. 适配层参考实现

Python 最小可用示例（OpenAI 兼容 provider 形态，可直接嵌入 pi-agent / DeepSeek harness）：

```python
import json, time, uuid, requests

class QoderCNClient:
    def __init__(self, pat: str, vpc_endpoint: str | None = None):
        self.pat = pat
        self._token, self._token_expire = None, 0.0
        # 域名解析：VPC 优先，否则默认（§3.3 派生规则）
        if vpc_endpoint:
            base = vpc_endpoint.removesuffix(".qoder.com.cn") \
                              .removesuffix("-openapi").removesuffix("-gateway")
            self.openapi = f"https://{base}-openapi.qoder.com.cn"
            self.infer   = f"https://{base}.qoder.com.cn"
        else:
            self.openapi = "https://openapi.qoder.com.cn"
            self.infer   = "https://api2-v2.qoder.sh"
        self.session_id = str(uuid.uuid4())

    def _ensure_token(self):
        """PAT → 短期 Bearer token（§2.2/§2.3），过期重换"""
        if self._token and time.time() < self._token_expire - 60:
            return self._token
        r = requests.post(f"{self.openapi}/api/v1/jobToken/exchange",
            headers={"Content-Type": "application/json",
                     "Accept": "application/json",
                     "User-Agent": "qoder/1.1.34"},
            json={"personal_token": self.pat}, timeout=30)
        r.raise_for_status()
        d = r.json()
        self._token = d.get("token") or d.get("access_token") or d.get("device_token")
        self._token_expire = d.get("expires_at") or d.get("expire_time") or (time.time() + 1800)
        return self._token

    def chat(self, messages, model="qwen3.8-max", tools=None, temperature=None):
        """OpenAI 兼容 chat completions（§4），返回 SSE 行迭代器"""
        req_id = str(uuid.uuid4())
        body = {
            "model": model, "messages": messages,
            "stream": True, "stream_options": {"include_usage": True},
            "metadata": {"context": {          # ★ 私有追踪字段，建议保留
                "request_id": req_id, "request_set_id": self.session_id,
                "session_id": self.session_id, "source_session_id": self.session_id,
                "task_id": req_id, "client_type": "cli"}},
        }
        if tools: body["tools"] = tools
        if temperature is not None: body["temperature"] = temperature
        resp = requests.post(f"{self.infer}/model/v1/chat/completions",
            headers={"Authorization": f"Bearer {self._ensure_token()}",
                     "Content-Type": "application/json",
                     "Accept": "text/event-stream",
                     "User-Agent": "qoder/1.1.34",
                     "X-Request-ID": req_id, "X-Session-ID": self.session_id},
            json=body, stream=True, timeout=300)
        if resp.status_code == 401:          # token 失效 → 强制重换后由调用方重试
            self._token = None; resp.raise_for_status()
        resp.raise_for_status()
        for line in resp.iter_lines(decode_unicode=True):
            if line and line.startswith("data: "):
                payload = line[6:]
                if payload == "[DONE]":
                    break
                yield json.loads(payload)
```

**接入 agent 框架**：把它包成标准 OpenAI 兼容 provider（baseURL=`{infer}/model/v1`，path=`/chat/completions`，外加 PAT→token 认证拦截器）即可。401/408/429/5xx 按 §4.4 重试矩阵处理。

---

## 7. 为什么不用官方对接路径

经评估，官方两条集成路径均不满足"**自有 agent 客户端管理会话**"的核心诉求，逆向直连（§2–§6）是唯一可行路径：

### 7.1 Qoder Agent SDK — ❌ 不适用

SDK 与 QoderCN CLI 走本地通道，**会话状态、工具执行循环全部由官方 CLI 进程托管**（SDK 文档原文："SDK 与 QoderCN CLI 之间默认走本地通道……文件写入和命令执行都发生在 QoderCN CLI 所在的环境里"）。接入 SDK 意味着：

- 会话（sessions）由 qoder-cn CLI 管理，你的 agent 客户端只拿到最终结果
- 上下文组装、工具调用循环都在 CLI 内部，无法嵌入自有 agent 的会话管理
- 等价于换壳继续用官方 CLI——与"qoder cn cli 不好用、想用其它 agent 客户端"的初衷矛盾

### 7.2 Forward API — ❌ 不适用

`api.qoder.com.cn` 上的 Forward API 是**企业管理面接口**（Templates / Identities / Sessions 管理），**不提供模型 chat completions 推理能力**；实测根路径仅返回 ALB 503（纯后端网关，无网页）。对个人自用场景无价值，本文档不再覆盖。

### 7.3 结论

| 路径 | 会话管理方 | 模型推理 | 适配自有 agent 客户端 |
|:--|:--|:--|:--|
| **逆向直连（本文档 §2–§6）** | ✅ 你的客户端 | ✅ 裸 OpenAI 形态 | ✅ **唯一可行** |
| Agent SDK | ❌ qoder-cn CLI 托管 | 经 CLI 进程 | ❌ |
| Forward API | ❌ 官方管理面 | ❌ 无 chat 接口 | ❌ |

---

## 8. 服务条款合规分析

**协议来源**：`https://docs.qoder.cn/support/service-agreement-and-privacy-policy.md` → 阿里云 terms.alicdn.com《平台服务协议》（通义云启（杭州）信息技术有限公司）。

### 8.1 关键条款原文

| 条款 | 原文要点 |
|:--|:--|
| **c) 条款** | "不得通过反向工程、反编译、反汇编或其他类似行为获得本服务涉及的源代码，否则由此引起的一切法律后果由您负责" |
| **d) 条款** | "未经获得我们的书面同意，您不得直接将本服务进行对外商业化，或以本服务为基础二次开发形成类似插件应用对外商业化" |
| 第122行 | "本协议的任何内容均不应被解释为授予您通过反编译……访问、使用……源代码的权利" |
| 服务形态 | 协议明确服务通过 "API" 形态提供——**API/SDK 是官方服务形态之一** |

### 8.2 结论（个人自用、非商用场景）

1. **d) 条款不触碰** ✅ —— 禁止的是"对外商业化"与"二次开发形成类似插件对外商业化"。个人自用、不分发、不收费，不在禁止范围内。
2. **API 对接本身不禁止** ✅ —— 协议未禁止用户通过官方 API/SDK 形态使用自己的账号；PAT 机制本身就是官方提供给用户做程序化访问的凭据。
3. **c) 条款是灰色地带** ⚠️ —— 对 CLI bundle 的反编译分析字面上触碰"反向工程获得源代码"禁令。缓解因素：① 分析目的是接口互通而非复制源码；② 未传播、未商业化衍生代码；③ 实际维权动机与损害均趋近于零。**但严格来说这是条款风险，不是权利。**
4. **实际风险画像**：个人自用适配层的主要现实风险不是法律，而是**工程性的**——非官方客户端的 `User-Agent`/`metadata.context` 指纹可能被风控拦截、端点随版本变更导致适配层失效、以及账号配额正常计费。

### 8.3 建议

- 自用场景下逆向直连（§2–§6）是唯一满足"自有 agent 客户端管理会话"的路径；保持 §5 的客户端指纹以降低风控概率
- **不要**分发适配层代码或将其产品化——那是 d) 条款的红线
- PAT 即密码：走 secret manager，不进日志，轮换后重建会话（官方 SDK 文档最佳实践原文）
- 官方 Agent SDK / Forward API 已评估不适用，理由见 §7

---

## 附录：信息来源

| 来源 | 路径 |
|:--|:--|
| CLI 源码 | `E:\dev_data\nodejs\v26.5.0\node_global\node_modules\@qodercn-ai\qoderclicn\bundle\qoderclicn.js`（32MB，混淆但字符串可检索） |
| gRPC proto | 同目录 `bundle\proto\chat.proto` |
| CN 认证文档 | `https://docs.qoder.cn/cli/authentication.md` |
| VPC 入门文档 | `https://docs.qoder.cn/getting-started/qoder-cn-vpc.md` |
| SDK 概览 | `https://docs.qoder.cn/cli/sdk/overview.md` |
| 服务协议 | `https://terms.alicdn.com/legal-agreement/terms/c_platform_service_agreement/20231023213402278/20231023213402278.html` |
| 文档总索引 | `https://docs.qoder.cn/llms.txt` |

> ⚠️ **时效声明**：以上端点、字段、域名派生规则提取自 v1.1.34 版本源码，Qoder 随时可能变更。生产使用前建议用最新版 CLI 抓包复核。
