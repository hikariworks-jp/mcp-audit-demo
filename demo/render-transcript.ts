// Turns the stream-json output of `claude -p` into a readable Markdown log:
// model, each tool call with its arguments, each tool result, and the final text.
import { readFile } from 'node:fs/promises';

interface Block {
  type: string;
  text?: string;
  name?: string;
  input?: unknown;
  content?: unknown;
  is_error?: boolean;
}

interface Event {
  type: string;
  subtype?: string;
  model?: string;
  mcp_servers?: { name: string; status: string }[];
  message?: { content?: Block[] | string };
  result?: string;
  num_turns?: number;
  duration_ms?: number;
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c: { text?: string }) => c.text ?? '').join('\n');
  return JSON.stringify(content);
}

function renderBlock(b: Block): string[] {
  if (b.type === 'text' && b.text?.trim()) return [`**assistant:** ${b.text.trim()}`, ''];
  if (b.type === 'tool_use') return [`### → ${b.name}`, '```json', JSON.stringify(b.input, null, 2), '```', ''];
  if (b.type === 'tool_result') {
    const label = b.is_error ? '← error' : '← result';
    return [`${label}:`, '```', resultText(b.content), '```', ''];
  }
  return [];
}

function render(e: Event): string[] {
  if (e.type === 'system' && e.subtype === 'init') {
    const servers = (e.mcp_servers ?? []).map((s) => `${s.name} (${s.status})`).join(', ');
    return [`- model: \`${e.model}\``, `- mcp servers: ${servers}`, ''];
  }
  if ((e.type === 'assistant' || e.type === 'user') && Array.isArray(e.message?.content)) {
    return e.message.content.flatMap(renderBlock);
  }
  if (e.type === 'result') {
    return ['---', `- turns: ${e.num_turns}`, `- duration: ${Math.round((e.duration_ms ?? 0) / 1000)} s`, ''];
  }
  return [];
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error('usage: node demo/render-transcript.ts <stream.jsonl>');
  const events = (await readFile(path, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Event);
  const lines = ['# claude -p run (rendered from stream.jsonl)', '', ...events.flatMap(render)];
  process.stdout.write(`${lines.join('\n')}\n`);
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
