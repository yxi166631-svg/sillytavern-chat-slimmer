# Chat Slimmer — SillyTavern 聊天记录瘦身

扫描、分析 SillyTavern 聊天 JSONL 文件，按用户选择清理历史快照或插件附加数据，并管理自动备份。

> 默认保留聊天正文、历史表格数据、各 swipe 元数据、世界书变量快照与历史生成上下文。LWB_SNAP 和 catgod_oracle 默认开启清理；纪要表相关字段及其他高风险规则默认保留。

## 功能

- 扫描所有角色卡聊天及自动备份，按角色卡筛选并定位当前聊天。
- 分析文件大小与可回收字段。
- 逐条校验 `mes` 正文；校验失败时不会写入输出文件。
- 非覆盖模式生成新的 `【已瘦身】…（瘦身）.jsonl` 文件，不覆盖原文件；文件重名时自动递增编号。
- 覆盖模式可先保留 `.pre-slim.bak`。
- 自动备份支持预演和清理。
- 每条聊天记录旁提供「删除」按钮：连续二次确认，并要求输入完整文件名；只删除原聊天 JSONL，不删除 backups。

## 从「安装扩展程序」安装

在酒馆「扩展管理」→「安装扩展程序」中粘贴仓库地址：

```text
https://github.com/yxi166631-svg/sillytavern-chat-slimmer
```

这会安装聊天瘦身的前端面板。该入口只安装第三方前端扩展，不会安装服务端插件；要使用扫描、分析和清理 API，还需在 SillyTavern 根目录运行下方 PowerShell 一键安装器（会同时安装服务端与前端）。完成后重启酒馆并刷新网页。
## 一键安装（Windows）

安装最新版到 SillyTavern 的 `data/default-user`，在 PowerShell 粘贴这一行：

```powershell
irm https://raw.githubusercontent.com/yxi166631-svg/sillytavern-chat-slimmer/main/install.ps1 | iex
```

脚本会提示你输入 SillyTavern 根目录（里面有 `server.js`），然后自动下载并安装服务端和扩展、启用 `enableServerPlugins`。聊天记录不会被读取或修改。若已有旧版插件，安装前会备份到酒馆根目录下的 `.chat-slimmer-backup-时间戳` 文件夹。安装完成后重启 SillyTavern 并刷新网页。

### Android / Termux

适用于酒馆运行在同一部 Android 手机上、通过 `http://127.0.0.1:8000` 访问的情况。安装前先停止 SillyTavern。

#### 1. 进入终端并确认路径

若通过启动菜单运行酒馆，先返回菜单，选择 Termux shell / 退出到终端，直到看到命令提示符。命令要输入 Termux，不是网页地址栏。

检查已知路径：

```bash
ls -l /root/SillyTavern/server.js /root/SillyTavern/config.yaml
ls -la /root/SillyTavern/data
```

第一条应找到两个文件，第二条显示用户目录（常见为 `default-user`）。路径不同就搜索：

```bash
find / -type f -path '*/SillyTavern/server.js' 2>/dev/null
```

去掉结果末尾 `/server.js` 即为酒馆根目录。确认根目录含 `server.js`、`config.yaml`、`data/`。

#### 2. 准备并运行安装器

缺少工具时运行 `pkg install curl unzip`；若 root shell 没有 `pkg`，回到平时使用的 Termux 环境安装。先从启动菜单正常停止酒馆，再在 Termux 运行：

```bash
curl -fsSL https://raw.githubusercontent.com/yxi166631-svg/sillytavern-chat-slimmer/main/install-termux.sh | bash
```

按提示输入酒馆根目录，例如 `/root/SillyTavern`。用户名默认 `default-user`：确认 `data/` 下有该目录就按回车，否则输入实际用户目录名。看到 `Chat Slimmer 安装完成。` 表示完成。

安装器将旧插件目录备份到根目录的 `.chat-slimmer-backup-时间戳`，并设置 `enableServerPlugins: true`。这是全局开关，会加载 `plugins/` 下所有服务端插件。它不会清理聊天记录；配置文件在需要修改时会备份。

#### 3. 重启并验证

从原启动菜单重启酒馆，在手机浏览器打开：

```text
http://127.0.0.1:8000/api/plugins/chat-slimmer/health
```
- **health 为 404**：确认目标路径正确、酒馆已重启、`enableServerPlugins` 为 `true`。
- **下载失败**：检查网络和 GitHub 连通性，保留错误信息及 `.chat-slimmer-backup-*`，不要删备份。
- **回滚**：停止酒馆，把备份中的服务端和扩展目录放回原位置；如有备份配置，也还原 `config.yaml`，再重启。

更新可再次运行同一安装命令；聊天记录不会被清理。


其他 SillyTavern 用户目录可先下载脚本，再传入用户名：

```powershell
$installer = Join-Path $env:TEMP 'install-chat-slimmer.ps1'; Invoke-WebRequest 'https://raw.githubusercontent.com/yxi166631-svg/sillytavern-chat-slimmer/main/install.ps1' -OutFile $installer; & $installer -TavernPath 'D:\SillyTavern' -User '用户名'
```

### 手动安装

1. 在 SillyTavern 根目录建立 `plugins/chat-slimmer/`，复制 `server/index.js` 和 `server/package.json`。
2. 在活动用户目录建立 `data/<user>/extensions/chat-slimmer/`，复制 `extension/index.js`、`extension/manifest.json` 和 `extension/style.css`。
3. 在 `config.yaml` 启用 `enableServerPlugins: true`，重启 SillyTavern，再刷新页面。

## 清理规则详解：逐项用途与影响

**勾选表示清理时删除该类数据。**点击「清理」或「清理所选」才会执行；没勾选就保留。LWB_SNAP 和 catgod_oracle 默认勾选；其余规则默认关闭，不会自动清理。「保留最近 N 个/条」只是数量，不会单独触发清理。

### 新手先看：怎么选

- 不确定数据用途：所有规则先保持关闭；扫描和分析只读取，不修改聊天文件。
- 想缩小大文件并尽量保留正文、表格：先分析。若主要体积来自历史快照和生成上下文，默认会清理 `LWB_SNAP` 与 `catgod_oracle`，分别保留最近 **2 个快照**和 **3 条上下文**；首次使用仍建议先生成非覆盖副本。旧楼层回滚点和旧上下文会减少，并非完全无损。
- 需要恢复旧变量状态或检查旧回复：关闭对应规则，或提高保留数。
- 表格、swipe、ACU 用途不熟悉：先保留，别仅凭字段名猜测可删除。

### 每项规则

#### `LWB_SNAP` — 小白X变量 / 规则快照
每份快照按消息序号保存楼层变量和规则状态。开启后只保留最新 N 个数字索引；旧数字索引会删除，非数字标记保留。填 2 留最近两份，填 0 删除所有数字索引快照。**影响：**旧楼层回滚点减少，聊天正文不变。需要恢复早期状态时关闭或增加 N；想瘦身可先在副本上试留 2 份。

#### `catgod_oracle` — 历史生成上下文
这是附在消息上的额外上下文，不是 AI 回复正文。开启后只保留最新 N 条含此字段的消息；更早的字段会删除，填 0 删除全部。格式错误的 JSONL 行会原样保留，不参与上下文字段处理。**影响：**该楼层正文仍保留，但旧回复当时的上下文无法从聊天文件查看或复现；`mes` 和 `swipes` 正文不由此规则删除。还需排查旧回复时关闭或增大 N；否则可先试留 3 条。

#### `hash_sheets` — 表格历史数据
表格扩展会读取此字段恢复或显示旧楼层表格状态，因此它不一定只是可重算缓存。勾选后会删除消息中的整个字段。**影响：**可能失去旧楼层的历史表格版本；当前表格能否显示取决于扩展是否另有当前状态副本。**建议保留**；只有已导出表格、确认不再需要历史版本后，才在副本上验证清理。
#### `tableEditMatches` — 表格编辑匹配状态
表格扩展用它比较、识别编辑匹配。勾选后删除字段，扩展可能重新计算。通常不是大体积来源。**建议保留**；确定要重建相关匹配时再清理。

#### `_acu_original_content` — ACU 优化前原文
正文优化时保存的原文备份。勾选后删除 `extra` 中的备份，不会用它覆盖当前正文。**影响：**无法再靠此字段撤销相应历史优化。还可能恢复原文就保留；确定无需撤销、另有副本后再清理。

#### `swipe_info` — 非当前候选回复元数据
与不同 swipe 候选回复对应的附加信息。勾选后清除非当前 swipe 的元数据，保留数组槽位避免索引错位；不会删除 `swipes` 中的候选回复正文。**影响：**旧候选的扩展元数据丢失，相关扩展需自行验证。**建议保留**；不熟悉用途或会切换旧候选时别勾选。

#### 空消息 / 完全重复消息
勾选后删除空白正文消息，以及与上一条保留消息说话方相同、正文完全相同的消息（对话需相邻；消息之间被删除的空行不打断比较）。**影响：**消息行数和后续楼层序号会变化，可能影响按序号关联的快照、表格、总结或其他扩展；相同内容也可能是有意发送。**建议保持关闭**，只在确认是错误楼层且接受序号变化时使用。

### 推荐操作顺序

1. 扫描并对目标聊天点「分析」，查看字段占用和预计回收量；预计值只是参考，实际以清理结果为准。
2. 首次使用选非覆盖模式，在新副本上测试。默认只清理 `LWB_SNAP`（保留 2）和 `catgod_oracle`（保留 3），纪要表及其他规则保持关闭。先看「分析」报告确认这两项确实能回收可观空间。
3. 打开副本，检查新旧对话、摘要、表格、swipe 和常用扩展；正文校验通过不等于所有扩展历史功能都经过验证。
4. 需要保持同一文件名继续聊天时才用覆盖，并保留 `.pre-slim.bak`；确认新文件可用后，再决定是否删除备份。

自动备份和 `.pre-slim.bak` 也占磁盘空间；面板中的 500 MB 是提示目标，不会自动触发清理。

## 找回丢失的聊天：扫描和恢复自动备份

v1.3.0 增加「找回丢失的聊天 / 自动备份恢复」。旧版本的扫描只统计备份数量和体积；新版可以逐个列出备份、预览末尾消息，并恢复为新聊天。

1. 在 Chat Slimmer 面板展开「找回丢失的聊天 / 自动备份恢复」，点「查找自动备份」。聊天消失后，先查找备份，再决定是否清理旧备份。
2. 列表显示用户、备份文件名、修改时间和体积，按时间从新到旧排列；可搜索文件名、日期或用户。这里的日期是文件修改时间，复制过的备份时间可能变化。
3. 点「预览末尾消息」确认内容。为了照顾手机内存，预览只读取末尾 256 KB，最多显示 8 条完整消息，每条最多 1200 字符。单条消息很大时可能没有可显示的完整消息，这不代表备份为空。
4. 为该备份选择正确的目标角色卡，点「恢复为新聊天」并确认。自动备份名称可能经过哈希或字符替换，所以不会凭文件名自动判断角色。请按预览内容选择。
5. 恢复成功后，在目标角色卡的「管理聊天文件」打开新生成的 `恢复-时间-编号.jsonl`。若没有显示，关闭并重新打开聊天列表。

恢复会先复制到临时文件，校验完整 JSONL 格式、消息正文和复制前后的 SHA-256，再发布为新聊天；保留原始备份、消息、metadata 和其他字段，不套用瘦身规则，不覆盖任何已有聊天。验证失败会中止恢复。恢复大备份需额外的磁盘空间和一定时间。

当前支持 `data/<用户>/backups/` 内的角色聊天 JSONL，恢复到同一用户下已有的角色聊天目录。目标角色尚无聊天目录时，先在酒馆为它建立一条聊天。群聊备份格式暂未支持；`.pre-slim.bak` 暂不在这个恢复列表内。多用户登录时只列出当前登录用户的备份。

**恢复的前提是备份文件还在，并且其中保存了你要找的内容。** 从未生成、已经被备份清理删除或磁盘损坏的文件，本功能没有可读取的副本；恢复只能回到所选备份保存时的进度。

## API

```text
GET  /api/plugins/chat-slimmer/health
GET  /api/plugins/chat-slimmer/scan
GET  /api/plugins/chat-slimmer/backups
POST /api/plugins/chat-slimmer/backup-preview { file }
POST /api/plugins/chat-slimmer/restore-backup { file, character }
POST /api/plugins/chat-slimmer/analyze        { file, rules }
POST /api/plugins/chat-slimmer/slim           { file, rules, overwrite, backup, verify }
POST /api/plugins/chat-slimmer/slim-all       { rules, minMB, overwrite }
POST /api/plugins/chat-slimmer/purge-baks     { dryRun }
POST /api/plugins/chat-slimmer/purge-backups  { keep, dryRun }
POST /api/plugins/chat-slimmer/delete-chat   { file, name }
```

删除按钮仅可操作 `data/*/chats/` 下的 `.jsonl` 聊天文件，不会删除 `backups/`；服务端会再次校验路径和文件名。面板会阻止删除当前正在打开的聊天，请先切换到其他聊天，并确认已有备份。

路径参数仅可访问 SillyTavern `data/` 内的 `.jsonl` 文件。MIT License.
