// Reduces the stream-json output of `claude -p` to what the demo needs
// (model, tool calls, tool results, final text, run summary) so that local
// settings such as installed skills, plugins and machine paths are not kept.
//
//   node demo/filter-stream.ts <raw.jsonl> <repo-path> > stream.jsonl
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';

type Obj = Record<string, unknown>;

function blocks(message: unknown, keep: (b: Obj) => Obj | null): Obj[] {
  const content = (message as { content?: unknown })?.content;
  if (!Array.isArray(content)) return [];
  return content.map((b) => keep(b as Obj)).filter((b): b is Obj => b !== null);
}

function keepAssistant(b: Obj): Obj | null {
  if (b.type === 'text') return { type: 'text', text: b.text };
  if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
  return null; // thinking blocks are not kept
}

function keepUser(b: Obj): Obj | null {
  if (b.type !== 'tool_result') return null;
  return { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content, is_error: b.is_error ?? false };
}

function filter(e: Obj): Obj | null {
  if (e.type === 'system' && e.subtype === 'init') {
    const servers = (e.mcp_servers as Obj[] | undefined) ?? [];
    return {
      type: 'system', subtype: 'init', model: e.model, permissionMode: e.permissionMode,
      claude_code_version: e.claude_code_version, tools: e.tools,
      mcp_servers: servers.map((s) => ({ name: s.name, status: s.status })),
    };
  }
  if (e.type === 'assistant') return { type: 'assistant', message: { content: blocks(e.message, keepAssistant) } };
  if (e.type === 'user') return { type: 'user', message: { content: blocks(e.message, keepUser) } };
  if (e.type === 'result') {
    return {
      type: 'result', subtype: e.subtype, is_error: e.is_error, num_turns: e.num_turns,
      duration_ms: e.duration_ms, stop_reason: e.stop_reason, permission_denials: e.permission_denials,
      models: Object.keys((e.modelUsage as Obj | undefined) ?? {}),
    };
  }
  return null;
}

async function main(): Promise<void> {
  const [path, repo] = process.argv.slice(2);
  if (!path || !repo) throw new Error('usage: node demo/filter-stream.ts <raw.jsonl> <repo-path>');
  const out: string[] = [];
  for (const line of (await readFile(path, 'utf8')).split('\n').filter(Boolean)) {
    const kept = filter(JSON.parse(line) as Obj);
    if (!kept || (Array.isArray((kept.message as Obj | undefined)?.content) &&
      ((kept.message as Obj).content as unknown[]).length === 0)) continue;
    out.push(JSON.stringify(kept).split(repo).join('<repo>').split(homedir()).join('~'));
  }
  process.stdout.write(`${out.join('\n')}\n`);
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
