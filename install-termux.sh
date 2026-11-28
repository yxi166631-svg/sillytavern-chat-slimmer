#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

REPO_ZIP="https://codeload.github.com/yxi166631-svg/sillytavern-chat-slimmer/zip/refs/heads/main"
say() { printf '%s\n' "$*"; }

command -v curl >/dev/null 2>&1 && command -v unzip >/dev/null 2>&1 || { say '缺少 curl 或 unzip，请先运行：pkg install curl unzip'; exit 1; }
read -r -p '输入手机上 SillyTavern 根目录（包含 server.js）：' TAVERN_ROOT </dev/tty
TAVERN_ROOT="${TAVERN_ROOT/#\~/$HOME}"
TAVERN_ROOT="$(cd "$TAVERN_ROOT" 2>/dev/null && pwd)" || { say '目录不存在。'; exit 1; }
[[ -f "$TAVERN_ROOT/server.js" && -f "$TAVERN_ROOT/config.yaml" ]] || { say '此目录需同时包含 server.js 和 config.yaml。'; exit 1; }

read -r -p 'SillyTavern 用户名 [default-user]: ' ST_USER </dev/tty
ST_USER="${ST_USER:-default-user}"
USER_DIR="$TAVERN_ROOT/data/$ST_USER"
[[ -d "$USER_DIR" ]] || { say "用户目录不存在：$USER_DIR"; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$TAVERN_ROOT/.chat-slimmer-backup-$STAMP"
WORK="$(mktemp -d)"
SERVER_TARGET="$TAVERN_ROOT/plugins/chat-slimmer"
EXT_TARGET="$USER_DIR/extensions/chat-slimmer"
SERVER_MOVED=0
EXT_MOVED=0
SERVER_INSTALLED=0
EXT_INSTALLED=0
CONFIG_CHANGED=0
mkdir -p "$BACKUP" "$TAVERN_ROOT/plugins" "$USER_DIR/extensions"

rollback() {
    status=$?
    if (( status != 0 )); then
        if (( CONFIG_CHANGED )); then cp -f "$BACKUP/config.yaml" "$TAVERN_ROOT/config.yaml"; fi
        if (( EXT_INSTALLED )) && [[ -d "$EXT_TARGET" ]]; then rm -rf "$EXT_TARGET"; fi
        if (( SERVER_INSTALLED )) && [[ -d "$SERVER_TARGET" ]]; then rm -rf "$SERVER_TARGET"; fi
        if (( EXT_MOVED )); then mv "$BACKUP/extension-chat-slimmer" "$EXT_TARGET"; fi
        if (( SERVER_MOVED )); then mv "$BACKUP/server-chat-slimmer" "$SERVER_TARGET"; fi
        say '安装失败，已尝试恢复安装前文件。'
    fi
    rm -rf "$WORK"
    exit "$status"
}
trap rollback EXIT

curl -fsSL "$REPO_ZIP" -o "$WORK/release.zip"
unzip -q "$WORK/release.zip" -d "$WORK/unpacked"
PACKAGE_ROOT="$(find "$WORK/unpacked" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
for file in server/index.js server/package.json extension/index.js extension/manifest.json extension/style.css; do
    [[ -f "$PACKAGE_ROOT/$file" ]] || { say "发布包缺少文件：$file"; exit 1; }
done

if [[ -d "$SERVER_TARGET" ]]; then mv "$SERVER_TARGET" "$BACKUP/server-chat-slimmer"; SERVER_MOVED=1; fi
if [[ -d "$EXT_TARGET" ]]; then mv "$EXT_TARGET" "$BACKUP/extension-chat-slimmer"; EXT_MOVED=1; fi
SERVER_INSTALLED=1`ncp -a "$PACKAGE_ROOT/server" "$SERVER_TARGET"
EXT_INSTALLED=1`ncp -a "$PACKAGE_ROOT/extension" "$EXT_TARGET"
rm -f "$SERVER_TARGET/README.md" "$EXT_TARGET/README.md"

cp -f "$TAVERN_ROOT/config.yaml" "$BACKUP/config.yaml"
CONFIG_CHANGED=1
if grep -qE '^[[:space:]]*enableServerPlugins[[:space:]]*:' "$TAVERN_ROOT/config.yaml"; then
    sed -i -E 's/^[[:space:]]*enableServerPlugins[[:space:]]*:.*/enableServerPlugins: true/' "$TAVERN_ROOT/config.yaml"
else
    printf '\nenableServerPlugins: true\n' >> "$TAVERN_ROOT/config.yaml"
fi

say 'Chat Slimmer 安装完成。'
say "服务端：$SERVER_TARGET"
say "扩展端：$EXT_TARGET"
say '已备份旧插件和配置；重启手机上的 SillyTavern 后再验证 health 接口。'
say "health: http://127.0.0.1:8000/api/plugins/chat-slimmer/health"
say "备份目录：$BACKUP"
trap - EXIT
rm -rf "$WORK"
exit 0
