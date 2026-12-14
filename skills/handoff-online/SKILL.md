---
name: handoff-online
description: 通过 Google Docs 在隔离的云端会话之间保存或恢复交接状态：会话结束时将进展沉淀为 Google Doc 交接文档，新会话启动时按文档恢复上下文与环境。
allowed-tools: drive docs_agent
disable-model-invocation: true
---

# Handoff Online

将当前会话状态持久化到 Google Doc，使全新的隔离云端 VM 会话无需依赖本地磁盘即可续接工作。交接文档统一存于 Google Drive（不要存放在会在 VM 间清空的本地 `$TMPDIR`）。

## 写入交接（结束会话）

1. **同步仓库状态**：在 Git 工作区中检查 `git status` 与未推送提交。由于新 VM 会丢失本地文件与未推送提交，在具备推送授权时将进行中的工作推送到远端分支（否则在交接文档中明确标出未推送改动），并记录仓库 URL、分支名与最新 commit SHA。
2. **定位或创建 Google Doc**：先在 Google Drive 中检索该项目或主题已有的交接文档（如 `Handoff - <project>`），存在则原地更新以保持单一事实源；不存在则先创建空白 Google Doc（`application/vnd.google-apps.document`），再通过 Docs 编辑器写入内容。
3. **编写精炼、链接驱动的 5 个章节**：
   - **目标与下次会话聚焦**：围绕用户传入的聚焦说明收窄范围。
   - **当前状态**：已完成里程碑、关键决策、仓库 URL、分支名与 commit SHA。
   - **参考资料**：用路径或 URL 链接规格文档、方案、ADR、issue、PR、commit 或 Drive 文件，不复制正文。
   - **未决事项与下一步**：具体、有序、可直接执行的行动清单。
   - **建议加载的 skills**：明确列出下次会话需加载的 skill（含项目环境初始化类 skill，因工具链与凭据不会跨 VM 持久保留）。
4. **脱敏检查**：严禁在文档中写入 API key、GitHub PAT、密码、token 或敏感个人数据。
5. **交付**：在对话中返回可点击的 Google Doc 链接，并附一段简短、可直接粘贴用于下次会话的恢复提示词。

**完成标准**：仓库状态已同步或明确标注；Google Doc 完整包含上述 5 个章节且无任何敏感凭据；对话已输出文档链接与恢复提示词。

## 恢复交接（启动新会话）

1. 通过链接或标题从 Google Drive 读取交接 Google Doc。
2. 加载 **建议加载的 skills** 中列出的全部 skill（例如在操作代码仓前先完成云端 VM 环境初始化）。
3. 克隆或切换到记录的仓库与分支，核对 commit SHA，随后直接开始执行第一条未决事项。

**完成标准**：清单中的 skill 已全部加载，仓库/分支/commit 与交接文档一致，且已着手推进首条未决事项。
