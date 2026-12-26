#!/bin/sh
set -eu
cd "$(dirname "$0")"
dest="$HOME/.local/bin/agentlink49"
cfg="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$HOME/.local/bin" "$cfg" "$apps"
install -m700 AgentLink "$dest"
desktop(){
 printf '[Desktop Entry]\nType=Application\nName=Agent Link 4.9\nExec="%s"%s\nTerminal=false\n' "$dest" "$1"
}
desktop ' --background' >"$cfg/agentlink49.desktop"
desktop '' >"$apps/agentlink49.desktop"
"$dest" >/dev/null 2>&1 &
