# @greypan/asset-cdn

> 本仓应用共享的资产 CDN URL 拼装、安全校验与响应式分桶选档工具（含 Cloudflare R2 / Images 适配）。

这是私有 workspace 包，不发布到 npm；在 workspace 应用中通过 `workspace:*` 协议引入。

## 导出能力

- **默认 CDN origin**：`DEFAULT_CDN_ORIGIN`（`https://cdn.greypan.com`）。
- **通用响应式分桶选档**：`selectSizeTier(cssSize, tiers, options?)`，支持 DPR 换算、浮点 epsilon 容差、有限大数乘积溢出截断与滞后降档防振荡（默认 `0.92` / `16px`）。
- **Cloudflare R2 / Images 适配**：`CLOUDFLARE_IMAGE_WIDTHS`、`DEFAULT_CLOUDFLARE_IMAGE_QUALITY`、`selectCloudflareImageWidth`、`isCloudflareImageTransformUrl`、`buildR2AssetUrl`、`buildCloudflareImageUrl`。

## 验证

```bash
pnpm exec turbo build --filter=@greypan/asset-cdn
pnpm exec turbo test --filter=@greypan/asset-cdn
```
