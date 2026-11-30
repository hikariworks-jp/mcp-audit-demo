#!/bin/sh
# Runs Claude Code headless (claude -p) against this MCP server once.
# Only this server's six tools are allowed; built-in tools are turned off.
# Output: demo/sample-run/<date>-<role>-claude/
set -eu

ROLE="${1:-operator}"
MODEL="${MODEL:-sonnet}"
cd "$(dirname "$0")/.."
REPO="$(pwd)"
OUT="demo/sample-run/$(date +%Y-%m-%d-%H%M)-$ROLE-claude"
mkdir -p "$OUT"

MCP_CONFIG=$(cat <<JSON
{"mcpServers":{"wholesale":{"command":"node","args":["src/main.ts"],
 "env":{"MCP_ROLE":"$ROLE","MCP_DRAFTS_DIR":"$OUT/drafts","MCP_AUDIT_LOG":"$OUT/audit.jsonl"}}}}
JSON
)

ALLOWED="mcp__wholesale__list_inquiries mcp__wholesale__get_inquiry mcp__wholesale__search_orders"
ALLOWED="$ALLOWED mcp__wholesale__get_order mcp__wholesale__check_inventory mcp__wholesale__save_reply_draft"

PROMPT=$(cat demo/prompt.txt)

# --tools "": no built-in tools (no Bash, no file edits, no web).
# --permission-mode dontAsk: anything not in --allowedTools is refused, never prompted.
# --setting-sources project: do not load user-level settings files.
#   (The user-level CLAUDE.md was still read in our run; see README.)
claude -p "$PROMPT" \
  --model "$MODEL" \
  --setting-sources project \
  --mcp-config "$MCP_CONFIG" --strict-mcp-config \
  --tools "" \
  --allowedTools $ALLOWED \
  --permission-mode dontAsk \
  --no-session-persistence \
  --output-format stream-json --verbose \
  > "$OUT/stream.raw.jsonl"

# Keep only model, tool calls/results and final text; drop local settings and paths.
node demo/filter-stream.ts "$OUT/stream.raw.jsonl" "$REPO" > "$OUT/stream.jsonl"
rm "$OUT/stream.raw.jsonl"
node demo/render-transcript.ts "$OUT/stream.jsonl" > "$OUT/transcript.md"
echo "saved to $OUT"
