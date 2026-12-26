#!/bin/sh
set -eu
cd "$(dirname "$0")"
dest="$HOME/Applications/AgentLink49"
mkdir -p "$HOME/Applications" "$HOME/Library/LaunchAgents"
install -m700 AgentLink "$dest"
plist="$HOME/Library/LaunchAgents/dev.agentlink.client49.plist"
tmp="$(mktemp -d)"
plutil -create xml1 "$tmp/agent.plist"
plutil -insert Label -string dev.agentlink.client49 "$tmp/agent.plist"
plutil -insert ProgramArguments -array "$tmp/agent.plist"
plutil -insert ProgramArguments.0 -string "$dest" "$tmp/agent.plist"
plutil -insert ProgramArguments.1 -string --background "$tmp/agent.plist"
plutil -insert RunAtLoad -bool YES "$tmp/agent.plist"
plutil -lint "$tmp/agent.plist"
install -m600 "$tmp/agent.plist" "$plist"
"$dest" >/dev/null 2>&1 &
