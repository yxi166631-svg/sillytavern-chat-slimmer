# Chat Slimmer — SillyTavern 聊天记录瘦身

扫描、分析 SillyTavern 聊天 JSONL 文件，按用户选择清理历史快照或插件附加数据，并管理自动备份。

> 默认保留聊天正文、历史表格数据、各 swipe 元数据、世界书变量快照与历史生成上下文。每条清理规则默认关闭；确认风险后再单独启用。

## 功能

- 扫描所有角色卡聊天及自动备份，按角色卡筛选并定位当前聊天。
- 分析文件大小与可回收字段。
- 逐条校验 `mes` 正文；校验失败时不会写入输出文件。
- 非覆盖模式生成新的 `【已瘦身】…（瘦身）.jsonl` 文件，不覆盖原文件；文件重名时自动递增编号。
- 覆盖模式可先保留 `.pre-slim.bak`。
- 自动备份支持预演和清理。

## 安装

1. 在 SillyTavern 根目录建立 `plugins/chat-slimmer/`，复制 `server/index.js` 和 `server/package.json`。
2. 在活动用户目录建立 `data/<user>/extensions/chat-slimmer/`，复制 `extension/index.js`、`extension/manifest.json` 和 `extension/style.css`（常见用户目录为 `default-user`）。
3. 在 `config.yaml` 启用 `enableServerPlugins: true`，重启 SillyTavern，再刷新页面。

## 清理规则与影响

| 规则 | 默认 | 说明 |
|---|---:|---|
| `lwbSnapHistory` | 关闭 | 移除较早 `LWB_SNAP` 快照会减少历史楼层变量/规则回滚点。 |
| `catgodOracleHistory` | 关闭 | 移除较早回复上下文后，无法再回看对应历史生成上下文。 |
| `hashSheets` | 关闭 | 表格扩展会从该字段读取历史表格数据；删除可能损失历史表格内容。 |
| `tableEditMatches` | 关闭 | 表格扩展用作匹配状态；删除后可能需要重新计算。 |
| `acuOriginalContent` | 关闭 | 删除后无法撤销相应历史正文优化。 |
| `trimSwipeInfo` | 关闭 | 清除非当前 swipe 的附加元数据；保留数组索引位置，但其他版本元数据会丢失。 |
| `dropEmptyDuplicate` | 关闭 | 会删除消息记录并改变楼层数量；请谨慎使用。 |

保持 `swipes` 与正文内容不变。清理前请保留可回滚副本；自动备份和 `.pre-slim.bak` 也会占用磁盘空间。

## API

```text
GET  /api/plugins/chat-slimmer/health
GET  /api/plugins/chat-slimmer/scan
POST /api/plugins/chat-slimmer/analyze        { file, rules }
POST /api/plugins/chat-slimmer/slim           { file, rules, overwrite, backup, verify }
POST /api/plugins/chat-slimmer/slim-all       { rules, minMB, overwrite }
POST /api/plugins/chat-slimmer/purge-baks     { dryRun }
POST /api/plugins/chat-slimmer/purge-backups  { keep, dryRun }
```

路径参数仅可访问 SillyTavern `data/` 内的 `.jsonl` 文件。MIT License.
