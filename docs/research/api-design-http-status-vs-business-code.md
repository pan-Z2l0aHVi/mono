# 国内外互联网大厂后端 HTTP API 设计调研：路由风格、HTTP 状态码与业务错误码

- **调研日期**：2026-12-09
- **调研范围**：IETF 标准、海外头部科技与 SaaS 厂商（Google、Microsoft、Stripe、GitHub、Slack）、国内头部互联网与云厂商（微信生态、飞书、钉钉、支付宝、腾讯云、阿里云）
- **来源原则**：全部结论仅采信一手官方文档、官方 API 规范仓库或 IETF RFC，并附带实时核验的一手链接。

## 核心结论

1. **路由风格已收敛至「资源 CRUD + 动作 POST」混合范式**：在现代外部 HTTP API 中，纯粹的教条式 REST（强行把所有动作塞进名词资源的 `PUT`/`PATCH`）与早期的单入口网关 RPC 都在退潮。主流做法是**资源查询与生命周期管理使用标准 RESTful 动词（`GET`/`POST`/`PATCH`/`DELETE`），跨资源或非标准状态流转操作使用显式动作 `POST`**（如 Google AIP-136 的 `:archive` 自定义方法、Stripe 的 `POST /v1/payment_intents/:id/cancel`、飞书的 `/users/batch_get_id`）。纯 RPC 风格（全 `POST` + `Action` 参数/Header）主要保留在云基础设施 OpenAPI（腾讯云 API 3.0、阿里云 RPC 风格）和历史通讯平台（Slack Web API）中。
2. **错误表达已形成清晰的代际分水岭：新世代统一走向「语义化 HTTP 状态码 + 结构化业务错误码」**：
   - **海外主流阵营**（IETF RFC 9457、Google AIP-193、Microsoft REST API Guidelines、Stripe、GitHub）高度一致地采用 **2xx/4xx/5xx 语义化 HTTP 状态码表达错误大类 + 响应体结构化机器可读错误码表达业务细分原因**。Slack Web API 是海外最著名的反例（RPC + HTTP 200 + `ok: false` + `error`），但其限流层仍保留 HTTP `429`。
   - **国内大厂呈现显著的「新旧代际切换」**：早期移动互联网与单网关时代诞生的接口普遍采用「全 HTTP 200 + 响应体 `errcode`/`code`」（微信公众号/小程序 API、旧版钉钉 `oapi.dingtalk.com`、支付宝经典 `gateway.do` 网关、腾讯云 API 3.0）；但**近几年推出的新一代开放平台与支付规范已全面转向 RESTful + 语义化 HTTP 状态码 + 业务错误码**，代表案例包括**微信支付 API v3**、**钉钉新版服务端 API（`api.dingtalk.com`）**、**飞书开放平台**、**阿里云 OpenAPI（RPC 与 ROA 双风格均返回 2xx/4xx/5xx）**，以及**支付宝开放平台推出符合 OAS 3.0 规范的 API v3**。
3. **业务错误码从「纯数字码」向「语义化字符串码」演进**：早期全 200 体系多用整型数字（如微信 `40001`、飞书 `41001`、支付宝网关 `40004`），而现代规范普遍采用稳定、自解释的字符串枚举（如 Stripe 的 `invalid_request_error` / `code`、微信支付 v3 的 `PARAM_ERROR` / `ORDER_NOT_EXIST`、钉钉新版的 `illegalParameter.messageBody`、腾讯云的 `AuthFailure.SignatureFailure`），并明确声明人类可读的 `message` 仅供排查或提示、**客户端禁止解析 `message` 文本做分支判断**。

## 国内外大厂 HTTP API 设计对照总表

| 厂商或标准                           | 路由与方法风格                                                                                                 | HTTP 状态码策略                                                                                         | 业务错误码与信封格式                                                                                                                                              | 一手官方来源                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| IETF RFC 9457                        | HTTP 通用标准                                                                                                  | 语义化 HTTP 状态码（通用 HTTP 设施继续依赖状态码）                                                      | `application/problem+json`：`type`（URI 主标识）、`status`、`title`、`detail`、`instance` 及扩展字段                                                              | [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/info/rfc9457/)                                                                                                                                                                                                                                            |
| Google API Design Guide              | 资源导向 CRUD + 动作自定义方法（AIP-136，`POST /v1/res/{id}:verb`）                                            | 语义化 HTTP 状态码（`google.rpc.Status` 映射到标准 HTTP 状态码，如 `PERMISSION_DENIED` 对应 `403`）     | `{"error": {"code", "message", "details": [ErrorInfo{reason, ...}]}}`                                                                                             | [AIP-193: Errors](https://google.aip.dev/193)、[AIP-136: Custom methods](https://google.aip.dev/136)                                                                                                                                                                                                                           |
| Microsoft REST API Guidelines        | 资源导向 RESTful（标准 HTTP 方法操作集合与实体）                                                               | 语义化 HTTP 状态码（`400`/`404` 等，重试场景推荐 `Retry-After` 头）                                     | `{"error": {"code", "message", "target", "details", "innererror"}}`；Graph 要求顶层 `code` 为状态码小驼峰，细分码放 `innererror`                                  | [Microsoft Graph Error Responses](https://github.com/microsoft/api-guidelines/blob/vNext/graph/articles/errorResponses.md)、[Microsoft Azure REST API Guidelines](https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md)                                                                                  |
| Stripe API                           | 混合风：资源路径（`GET`/`POST`）+ 显式动作子路径（`POST /v1/payment_intents/:id/confirm`、`/cancel`）          | 语义化 HTTP 状态码（`2xx` 成功；`400`/`401`/`402`/`403`/`404`/`429` 客户端/业务失败；`5xx` 服务端故障） | 错误对象含 `type`（`api_error`/`card_error`/`idempotency_error`/`invalid_request_error`）、`code`、`decline_code`、`message`、`param`、`doc_url`                  | [Stripe API Reference: Errors](https://docs.stripe.com/api/errors)、[Stripe Payment Intents](https://docs.stripe.com/api/payment_intents)                                                                                                                                                                                      |
| GitHub REST API                      | 经典 RESTful 资源路径（`GET`/`POST`/`PUT`/`PATCH`/`DELETE`）                                                   | 语义化 HTTP 状态码（`403`/`429` 限流、`404` 隐藏无权私有资源、`422` 校验失败、`500` 服务异常）          | JSON 对象含 `message`、`errors`（含条目级 `code`）与文档链接；限流附 `retry-after`、`x-ratelimit-remaining`                                                       | [Troubleshooting the REST API - GitHub Docs](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)                                                                                                                                                                                                  |
| Slack Web API                        | 纯 RPC 风格（200+ `family.action` 方法，如 `chat.getPermalink`）                                               | 业务错误统一返回 HTTP `200`；传输层限流返回 HTTP `429`                                                  | 顶层布尔 `ok` 决定成败；失败为 `{"ok": false, "error": "channel_not_found"}`，警告为 `ok: true` + `warning`                                                       | [Slack Web API](https://docs.slack.dev/apis/web-api/)、[Using the Web API](https://docs.slack.dev/tools/java-slack-sdk/guides/web-api-basics)                                                                                                                                                                                  |
| 微信公众平台 / 开放平台 / 小程序 API | 动作导向路径（`GET`/`POST`）                                                                                   | 业务及协议错误均在响应体以 `errcode` 返回（含 `43001` 需 GET、`43002` 需 POST 等）                      | 整型 `errcode`（`0` 为成功，`-1` 系统繁忙，`40001` 凭证无效）+ 字符串 `errmsg`（附 `rid`）                                                                        | [微信开发者平台全局错误码](https://developers.weixin.qq.com/doc/oplatform/developers/errCode/)、[常见 40001 报错说明](https://developers.weixin.qq.com/doc/knowledge/595842236a38d7ac.html)                                                                                                                                    |
| 微信支付 API v3                      | RESTful JSON 风格                                                                                              | 严格语义化 HTTP 状态码（`200`/`202`/`204`/`400`/`401`/`403`/`404`/`405`/`429`/`500`/`502`/`503`）       | 失败响应体为结构化 JSON：`code`（大写蛇形字符串，如 `PARAM_ERROR`、`SIGN_ERROR`、`ORDER_NOT_EXIST`）+ `message`，响应头带 `Request-ID`                            | [微信支付 API v3 基本规则](https://pay.weixin.qq.com/doc/v3/partner/4012081726)、[微信支付 API v3 HTTP 状态码](https://pay.weixin.qq.com/doc/v3/merchant/4012081717)                                                                                                                                                           |
| 飞书开放平台（字节跳动）             | 混合风：RESTful 资源路径（`/open-apis/{domain}/{version}/{resource}`）+ 动作子路径（如 `/users/batch_get_id`） | 语义化 HTTP 状态码（`400`/`405`/`500` 等）与响应体 `code` 双层表达                                      | 统一响应信封 `{"code": 0, "msg": "success", "data": {...}}`；失败时非零整型 `code`（如 `40001`、`41001`、`2500002`）+ `msg` + `log_id`                            | [飞书开放平台通用错误码](https://open.feishu.cn/document/server-docs/api-call-guide/generic-error-code)、[修改用户部分信息](https://open.feishu.cn/document/server-docs/contact-v3/user/patch?lang=zh-CN)                                                                                                                      |
| 钉钉开放平台（旧版 vs 新版）         | 旧版 `oapi.dingtalk.com` 动作导向；新版 `api.dingtalk.com` 明确转向 RESTful（`GET`/`POST`/`PUT`/`DELETE`）     | 旧版统一返回 `errcode`（甚至 `errcode: 404`）；新版转向语义化 HTTP 状态码（`400`/`403`/`500`/`502` 等） | 旧版：`{"errcode": 0, "errmsg": "ok"}`（`errcode=88` 嵌套 `sub_code`/`sub_msg`）；新版：语义字符串错误码（如 `illegalParameter.messageBody`、`permissionDenied`） | [如何调用新版服务端API](https://open.dingtalk.com/document/orgapp/dingtalk-openapi-overview)、[新版全局错误码](https://open.dingtalk.com/document/development/server-api-error-codes-1)、[旧版错误码](https://open.dingtalk.com/document/personalapp/error-code)                                                               |
| 支付宝开放平台（经典网关 vs API v3） | 经典模式单入口 RPC 网关（`openapi.alipay.com/gateway.do` + `method` 参数）；新推符合 OAS 3.0 的 API v3         | 经典网关通过响应体两级返回码表达网关与业务状态；API v3 转向标准 OAS 3.0 协议                            | 经典网关：`code`/`msg`（网关返回码，如 `40004 Business Failed`）+ `sub_code`/`sub_msg`（业务返回码，如 `ACQ.TRADE_HAS_SUCCESS`）                                  | [支付宝接入准备](https://opendocs.alipay.com/mini-game/07x6o0)、[查询交易退款接口](https://opendocs.alipay.com/open/03w0aj)                                                                                                                                                                                                    |
| 腾讯云 API 3.0                       | 纯 RPC 风格（推荐全 `POST /` + `application/json` + `X-TC-Action` 请求头）                                     | 明确规定只要请求被服务端正常处理，HTTP 状态码一律返回 `200`（签名失败也返回 `200` 而非 `401`）          | 固定包裹 `Response` 与 `RequestId`；失败时出现 `Response.Error`，含点分字符串 `Code`（如 `AuthFailure.SignatureFailure`）与 `Message`                             | [腾讯云云服务器返回结果](https://cloud.tencent.com/document/product/213/15694)、[腾讯云 API 3.0 请求结构](https://intl.cloud.tencent.com/zh/document/product/1080/38764)                                                                                                                                                       |
| 阿里云 OpenAPI                       | RPC（`CanonicalURI=/` + `Action` 参数）与 ROA（RESTful 路径如 `/api/v1/clusters`）双风格并存                   | 无论 RPC 还是 ROA，均使用语义化 HTTP 状态码（`2xx` 成功，`4xx`/`5xx` 失败）                             | 响应含 `RequestId`，报错含字符串 `Code`（如 `SignatureDoesNotMatch`、`IncorrectStatus.TransitRouter`）与 `Message`                                                | [阿里云 RPC 风格公共参数](https://help.aliyun.com/zh/document_detail/91846.html)、[阿里云 ROA 风格签名机制](https://help.aliyun.com/zh/model-studio/roa-style-request-body-signature-mechanism)、[GetRequestLog 响应规范](https://help.aliyun.com/zh/openapi/developer-reference/api-openapiexplorer-2024-11-30-getrequestlog) |

## 国际标准与海外大厂阵营拆解

### 1. IETF RFC 9457：跨厂商错误详情的协议级标准

[RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/info/rfc9457/)（2023 年 7 月发布，取代 RFC 7807）明确指出：HTTP 状态码本身往往不足以表达细粒度业务错误，因此定义了 `application/problem+json`（及 XML 版本）作为机器可读的错误详情载体。其核心设计原则包括：

- **传输层与业务层职责分离**：规范强调「通用 HTTP 软件（网关、缓存、代理）依然使用 HTTP 状态码」，同时在 JSON 体中提供 `status` 字段记录原始状态码，以便消息经中间代理改写或脱离 HTTP 上下文持久化后仍可追溯。
- **稳定机器标识与扩展字段**：以 `type`（URI 引用，缺省为 `about:blank`）作为错误类型的首要机器标识；`detail` 面向调用方纠错，规范明确要求**消费端不应解析 `detail` 文本来提取结构化信息**，而应通过自定义扩展成员传递参数级或业务级数据。

### 2. Google API Design Guide：资源导向 + 自定义动作 + 结构化 ErrorInfo

Google 在面向外部与内部统一 API 规范中确立了最具代表性的「混合风 + 双层错误」样板：

- **路由混合风（AIP-136）**：[AIP-136: Custom methods](https://google.aip.dev/136) 规定优先使用标准 CRUD 方法；对难以用标准 CRUD 表达的业务动作，采用自定义方法，HTTP 方法限定为 `GET`（只读）或 `POST`（有副作用/状态变更），路径以冒号连接小驼峰动词（如 `:archive`），从而避免生造伪资源名词。
- **双层错误模型（AIP-193）**：[AIP-193: Errors](https://google.aip.dev/193) 基于 `google.rpc.Status`，在 HTTP/JSON 映射中将规范状态码转换为对应 HTTP 状态码（如无权限一律在检查资源存在性之前返回 `PERMISSION_DENIED` 即 HTTP `403`），并在 `details` 中携带机器可读的 `ErrorInfo.reason`，同时要求 `message` 保持简洁、可操作。

### 3. Microsoft REST API Guidelines：分层错误码与向后兼容约束

Microsoft 在 [Microsoft Graph Error Responses](https://github.com/microsoft/api-guidelines/blob/vNext/graph/articles/errorResponses.md) 与 [Microsoft Azure REST API Guidelines](https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md) 中统一使用标准 HTTP 状态码（并对可重试瞬时错误推荐返回 `Retry-After` 头），响应体固定为单层 `{"error": {"code", "message", "target", "details", "innererror"}}`：

- Graph 规范提出一条非常深刻的演进约束：顶层 `code` 必须与 HTTP 状态码描述一致（如 `notFound`），**新增客户端可见的顶层 `code` 属于破坏性变更（breaking change）**，因此更细粒度的业务错误码应放在 `innererror` 对象中向下嵌套。
- 明确区分开发者诊断信息与终端用户提示：`message` 面向应用开发者排障，不应做面向终端用户的本地化翻译。

### 4. Stripe 与 GitHub：开发者体验标杆的务实 REST 实践

- **Stripe API**：是「资源 CRUD + 动作 POST」混合风的教科书案例。在 [Stripe Payment Intents](https://docs.stripe.com/api/payment_intents) 中，创建与查询遵循资源路径（`POST /v1/payment_intents`、`GET /v1/payment_intents/:id`），而确认、扣款、取消等状态机跃迁直接定义为动作子路径（`POST /v1/payment_intents/:id/confirm`、[POST /v1/payment_intents/:id/cancel](https://docs.stripe.com/api/payment_intents/cancel)）。在 [Stripe API Reference: Errors](https://docs.stripe.com/api/errors) 中，Stripe 严格区分 HTTP `400`（参数缺失或非法）、`401`（鉴权失败）、`402`（参数合法但业务执行失败，如银行卡拒付）、`403`/`404`/`429`/`5xx`，并在错误体中提供 `type` 枚举、`code`、`decline_code`、`param` 与 `doc_url`。
- **GitHub REST API**：在 [Troubleshooting the REST API - GitHub Docs](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api) 中展示了一个高安全性的状态码细节——当未授权请求访问私有仓库时，GitHub 刻意返回 **`404 Not Found` 而非 `403 Forbidden`**，以防止攻击者枚举私有资源是否存在；参数校验失败返回 `422 Unprocessable Entity` 并在 `errors` 数组中附带机器可读 `code`；限流返回 `403` 或 `429` 并配合 `retry-after` 与 `x-ratelimit-reset` 响应头。

### 5. Slack Web API：海外「纯 RPC + HTTP 200」的典型对照

Slack Web API 是海外大厂中罕见的非 RESTful 阵营代表。根据 [Slack Web API](https://docs.slack.dev/apis/web-api/) 与 [Using the Web API](https://docs.slack.dev/tools/java-slack-sdk/guides/web-api-basics) 文档：

- 接口全部采用超过 200 个 `family.action` 命名的 RPC 方法（如 [chat.getPermalink](https://docs.slack.dev/reference/methods/chat.getPermalink)、[files.getUploadURLExternal](https://docs.slack.dev/reference/methods/files.getUploadURLExternal)）。
- 所有正常到达业务层的响应均返回 JSON 对象并包含顶层布尔字段 `ok`；**应用级错误默认返回 HTTP `200` + `{"ok": false, "error": "channel_not_found"}`**，调用方必须检查 `ok` 而非仅检查 HTTP 状态码。
- 唯一保留标准 HTTP 错误语义的边界是基础设施限流：方法文档明确要求客户端遵守 **HTTP `429 Too Many Requests`** 并等待重试。

## 国内大厂阵营拆解与代际演进分析

国内大厂的 HTTP API 设计并非铁板一块，而是可以清晰划分为**三大阵营**，且正在经历从「全 200 + 业务码」向「RESTful + 语义化 HTTP 状态码 + 结构化业务码」的显著代际迁移。

### 1. 微信生态的鲜明对照：公众号/小程序旧体系 vs 微信支付 API v3

微信内部两大开放体系恰好完整呈现了国内 API 设计的两代范式：

- **早期体系（公众号 / 开放平台 / 小程序服务端 API）**：在 [微信开发者平台全局错误码](https://developers.weixin.qq.com/doc/oplatform/developers/errCode/) 中，响应体统一使用整型 `errcode`（`0` 表示成功，`-1` 表示系统繁忙，`40001` 表示 `access_token` 无效或非最新，`45009` 表示超出日配额）与 `errmsg`。甚至连 HTTP 方法错误（`43001 require GET method`、`43002 require POST method`）和强制 HTTPS（`43003 require https`）都被编码为业务体里的 `errcode`。
- **新世代体系（微信支付 API v3）**：微信支付在从 v2（XML + `return_code`/`result_code`）升级至 API v3 时进行了彻底重构。[微信支付 API v3 基本规则](https://pay.weixin.qq.com/doc/v3/partner/4012081726) 与 [微信支付 API v3 HTTP 状态码](https://pay.weixin.qq.com/doc/v3/merchant/4012081717) 明确规定：
  - 使用 JSON 与 RESTful 风格，通过 `Request-ID` 响应头追踪请求。
  - **直接用 HTTP 状态码表达请求处理结果**：`200`（成功有 Body）、`202`（已受理待处理）、`204`（成功无 Body）、`400`（参数/协议非法，如 `PARAM_ERROR`）、`401`（签名失败 `SIGN_ERROR`）、`403`（权限异常 `NO_AUTH`）、`404`（资源不存在 `ORDER_NOT_EXIST`）、`405`（方法错误）、`429`（限流 `RATELIMIT_EXCEEDED`）、`500`/`502`/`503`（服务端故障 `SYSTEM_ERROR`/`SERVICE_UNAVAILABLE`）。
  - 失败时在响应体返回结构化 `code`（大写蛇形字符串）与 `message`，且同一 `code` 可对应不同 `message`。

### 2. 钉钉开放平台与支付宝开放平台：阿里/蚂蚁系的代际切换

- **钉钉开放平台（明确划分新旧两代规范）**：
  - **旧版服务端 API**（域名 `https://oapi.dingtalk.com`，见 [开发须知](https://open.dingtalk.com/document/org/before-you-start) 与 [旧版错误码](https://open.dingtalk.com/document/personalapp/error-code)）：完全沿袭早期 `errcode`/`errmsg` 模式（`errcode = 0` 成功，`errcode = 88` 时再看 `sub_code`/`sub_msg`，连 URI 不存在也返回 `{"errcode": 404, "errmsg": "请求的URI地址不存在"}`）。
  - **新版服务端 API**（DingTalk OpenAPI，域名 `https://api.dingtalk.com`，见 [如何调用新版服务端API](https://open.dingtalk.com/document/orgapp/dingtalk-openapi-overview) 与 [新版全局错误码](https://open.dingtalk.com/document/development/server-api-error-codes-1)）：官方定义为「以资源为中心进行开放，参数使用风格遵循 RESTful」，路径统一为 `{HTTP method} https://api.dingtalk.com/{version}/{resource}`，支持 `GET`/`POST`/`PUT`/`DELETE`（其中 `POST` 明确用于「创建新的资源或执行某个操作」），响应改用 **语义化 HTTP 状态码（`400`/`403`/`500`/`502` 等）+ 语义化字符串错误码**（如 `illegalParameter.messageBody`、`invalidParameter`、`permissionDenied`）。
- **支付宝开放平台（单网关 RPC 向 OAS 3.0 演进）**：
  - 经典协议采用统一网关入口 `https://openapi.alipay.com/gateway.do`（见 [支付宝接入准备](https://opendocs.alipay.com/mini-game/07x6o0)），通过 `method` 参数路由接口、业务参数序列化在 `biz_content` 中；响应采用 `code`/`msg`（网关层，如 `40004 Business Failed`）与 `sub_code`/`sub_msg`（业务层，如 `ACQ.TRADE_HAS_SUCCESS`）两级码（见 [查询交易退款接口](https://opendocs.alipay.com/open/03w0aj)）。
  - 针对经典网关协议处理复杂、生态工具不兼容的问题，支付宝开放平台已推出 **符合 OAS 3.0 规范的 API v3**（见 [查询交易退款接口](https://opendocs.alipay.com/open/03w0aj)、[发起扣款接口](https://opendocs.alipay.com/open/03w0ag) 与 [支付宝文件上传接口](https://opendocs.alipay.com/solution/0dqihd) 顶部官方公告：「为开发者能享受更简单的协议处理逻辑、更丰富的开源工具配套、更低的接口响应时延，支付宝开放平台推出符合 OAS 3.0 规范的 API v3」）。

### 3. 飞书开放平台：语义 HTTP 状态码与统一信封的折中路线

飞书（字节跳动）诞生较晚，没有早期单网关包袱，但同时吸收了国内开发者对统一响应信封的习惯：

- **混合路由风格**：见 [调用服务端API（Go SDK）](https://open.feishu.cn/document/server-side-sdk/golang-sdk-guide/calling-server-side-apis) 与 [调用服务端API（Python SDK）](https://open.feishu.cn/document/server-side-sdk/python--sdk/invoke-server-api?lang=zh-CN)，路径遵循 `/open-apis/{domain}/{version}/{resource}`（如 `POST /open-apis/docx/v1/documents`、`PATCH /open-apis/contact/v3/users/...`），同时允许动作型子路径（如 `/open-apis/contact/v3/users/batch_get_id`）。
- **双层错误表达**：见 [修改用户部分信息](https://open.feishu.cn/document/server-docs/contact-v3/user/patch?lang=zh-CN) 与 [查询发薪活动列表](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/payroll-v1/payment_activity/list)，接口**同时返回语义化 HTTP 状态码（如 `400`、`405`、`500`）和统一 JSON 信封 `{"code": 0, "msg": "success", "data": {...}}`**（失败时 `code` 为非零整型如 `40001`、`41001`、`2500002`）。这样既保留了网关/监控层通过 HTTP 状态码识别异常的能力，又兼容国内客户端团队习惯的统一 `code/msg/data` 反序列化模型。

### 4. 云厂商分道扬镳：腾讯云 API 3.0（纯 RPC + 全 200）vs 阿里云 OpenAPI（RPC/ROA + 语义状态码）

两大国内云厂商在 OpenAPI 规范上形成了极具参考价值的对照：

- **腾讯云 API 3.0**：采用彻底的 RPC over HTTP 风格——推荐全 `POST /` + `application/json` + `X-TC-Action` 请求头（见 [腾讯云 API 3.0 请求结构](https://intl.cloud.tencent.com/zh/document/product/1080/38764) 与 [ProcessMedia 接口示例](https://intl.cloud.tencent.com/document/api/266/34125)）。在 [腾讯云云服务器返回结果](https://cloud.tencent.com/document/product/213/15694) 中，官方以醒目提示明确规定：

  > 目前只要请求被服务端正常处理了，响应的 HTTP 状态码均为 200。例如返回的消息体里的错误码是签名失败，但 HTTP 状态码是 200，而不是 401。

  调用方完全依据响应体中是否存在 `Response.Error`（含点分字符串 `Code` 如 `AuthFailure.SignatureFailure` 与 `Message`）判断成败。

- **阿里云 OpenAPI**：同时支持 RPC 风格（`CanonicalURI` 为 `/`，通过 `Action` 参数分发）与 ROA 风格（RESTful 资源路径如 `/api/v1/clusters`，配合 `GET`/`POST`/`PUT`/`DELETE`，见 [阿里云 ROA 风格签名机制](https://help.aliyun.com/zh/model-studio/roa-style-request-body-signature-mechanism) 与 [CLI 常见错误排查](https://help.aliyun.com/zh/cli/cli-troubleshooting)）。但与腾讯云不同，[阿里云 RPC 风格公共参数](https://help.aliyun.com/zh/document_detail/91846.html) 明确规定：**返回 `2xx` HTTP 状态码表示调用成功，返回 `4xx` 或 `5xx` HTTP 状态码表示调用失败**，并配合 `Code`、`Message` 与 `RequestId`（见 [GetRequestLog 响应规范](https://help.aliyun.com/zh/openapi/developer-reference/api-openapiexplorer-2024-11-30-getrequestlog) 中的 `httpStatusCode: 404` + `errorCode: IncorrectStatus.TransitRouter`）。

## 为什么会出现「全 HTTP 200 + 业务码」与「语义 HTTP 状态码 + 业务码」的分化

两种模式并非简单的「优劣对错」，而是源于不同的工程历史与基础设施边界：

1. **「全 HTTP 200 + 业务码」的历史动因与代价**：
   - **历史动因**：早期企业防火墙/运营商代理/移动端网络库对非 200 响应会拦截、篡改 Body 或直接抛异常而不暴露响应体；部分老旧监控系统把所有 `4xx` 误算作服务端可用性故障；内部 RPC 网关（如早期 Dubbo/Thrift 透传到 HTTP）天然把 HTTP 仅当传输通道。
   - **现代代价**：破坏了整个 HTTP 生态的通用语义——CDN、API 网关、反向代理、APM 监控（SLI/SLO 按 5xx 统计）、OpenAPI 3.0 代码生成工具、浏览器 `fetch` 与 TanStack Query 等现代客户端生态均默认依赖 `2xx`/`4xx`/`5xx` 区分成功、客户端错误与服务端故障，全 200 迫使每一层中间件都必须解析 JSON 响应体才能判断请求是否失败。
2. **「语义化 HTTP 状态码 + 细粒度业务错误码」成为新世代共识的原因**：
   - **粗细两级正交解耦**：HTTP 状态码负责**协议与基础设施层**（是否成功 `2xx`、是否需重新认证 `401`、是否无权限 `403`、是否可退避重试 `429`/`503`、是否计入服务端故障率 `5xx`）；响应体中的 `code` 负责**业务与客户端交互层**（如同样是 `401`，区分 `invalid_credentials`、`token_expired` 还是触发重放吊销的 `token_reused`）。
   - **零包袱对接 OpenAPI / SDK / 可观测性**：微信支付 v3、钉钉新版 OpenAPI、支付宝 API v3 的集体转向，本质上都是在为开放生态降低接入摩擦、兼容标准 OAS 3.0 与通用网关/监控基础设施。

## 面向本项目 apps/user-server 的落地对照建议

对照 `docs/adr/0017-user-server-architecture.md` 中 `apps/user-server` 的现有架构设计，本项目当前的外部 HTTP API 选择已经高度契合海外一线与国内新世代大厂的演进共识，无需推翻重做，只需在若干细节上保持约束与微调：

1. **路由风格：保持当前的「资源 CRUD + 动作 POST」混合风**
   - 现状：认证状态机动作采用 `/v1/auth/{register,login,refresh,logout,logout-all,change-password}`（动作 `POST`），用户资料与活跃会话管理采用 `/v1/users/me`（`GET`/`PATCH`）和 `/v1/users/me/sessions`（`GET`、`DELETE /:id`）。
   - 对照评估：与 Stripe（`/payment_intents/:id/confirm`）、Google AIP-136、钉钉新版 OpenAPI 和飞书的混合范式完全一致。认证流程天然属于状态机动作而非资源增删，强行改成纯名词 REST（如 `POST /v1/tokens` + `DELETE /v1/tokens/current`）反而降低可读性；而个人资料与会话列表属于清晰资源实体，使用 `GET`/`PATCH`/`DELETE` 最直观。
2. **HTTP 状态码 + 业务错误码：坚持当前双层设计，拒绝回退至「全 HTTP 200」**
   - 现状：统一使用语义化 HTTP 状态码（如 `401 token_reused`、`429 rate_limited`）搭配 `{"error": {"code": "...", "message": "..."}}` 错误信封，成功响应直接返回业务数据对象，不额外套 `{"code": 0, "data": ...}` 壳。
   - 对照评估：这与 Microsoft REST API Guidelines、Google AIP-193、Stripe 及微信支付 API v3 高度一致，且能直接让反向代理（Nginx/Caddy/Cloudflare）、网关限流、Prometheus/OpenTelemetry 指标天然区分 `4xx` 业务/客户端错误与 `5xx` 服务故障，同时让 Web 与 Interweave 桌面端客户端准确处理 `401` 刷新与 `429` 退避。
3. **可借鉴的 4 项精细化规范建议（供后续演进参考）**
   - **错误码稳定性契约**：参考 Microsoft Graph 与微信支付 v3 规范，将 `error.code`（小写蛇形枚举，如 `token_reused`、`rate_limited`）视为**对外稳定契约**，客户端仅允许分支匹配 HTTP 状态码与 `error.code`，禁止解析 `error.message` 文案；`error.message` 仅用于开发者日志与排查。
   - **429 与瞬时错误附带 `Retry-After` 响应头**：参考 Microsoft REST API Guidelines 与 GitHub REST API，当 Argon2id 并发信号量触发 `429 rate_limited` 或 `503` 摘流时，建议附带 `Retry-After` 响应头，便于客户端执行标准退避。
   - **字段级校验错误扩展位**：若后续注册/改密/资料更新接口需要前端在具体表单项下高亮错误，可参考 Stripe 的 `param` 或 RFC 9457 / Microsoft 的 `details` 数组，在 `error` 对象中向后兼容地新增可选字段（如 `details: [{"field": "email", "code": "invalid_format"}]`），而不破坏现有 `{"error": {"code", "message"}}` 结构。
   - **统一请求追踪头**：参考微信支付 v3（`Request-ID`）、阿里云/腾讯云（`RequestId`）与飞书（`log_id`），在所有成功与错误 HTTP 响应中透出 `X-Request-Id` 响应头（并可按需在 `error` 中透出 `request_id`），方便 Web / Interweave 端报错时直接关联服务端脱敏访问日志。
