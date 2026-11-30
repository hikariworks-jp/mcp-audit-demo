// Scripted run (no LLM): connects to the server with the MCP SDK client and
// calls tools in a fixed order. Used for the viewer example, where the point
// is that a write call is refused even when a client sends it directly.
//
//   node demo/scripted-run.ts viewer
//   node demo/scripted-run.ts operator
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

type Step = [string, Record<string, unknown>];

const READS: Step[] = [
  ['list_inquiries', {}],
  ['get_inquiry', { inquiry_id: 'Q-001' }],
  ['get_order', { order_id: 'O-1018' }],
];
const WRITE: Step = [
  'save_reply_draft',
  { inquiry_id: 'Q-001', subject: 'Re: 注文 O-1018 の納期について', body: '(台本実行のための短い本文)' },
];

async function main(): Promise<void> {
  const role = process.argv[2];
  if (role !== 'viewer' && role !== 'operator') throw new Error('usage: scripted-run.ts viewer|operator');
  const date = new Date().toISOString().slice(0, 10);
  const out = join('demo', 'sample-run', `${date}-${role}-scripted`);
  await mkdir(out, { recursive: true });
  const env = {
    ...getDefaultEnvironment(),
    MCP_ROLE: role,
    MCP_DRAFTS_DIR: join(out, 'drafts'),
    MCP_AUDIT_LOG: join(out, 'audit.jsonl'),
  };
  const client = new Client({ name: 'scripted-run', version: '0.1.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/main.ts'], env }));
  const lines = [`# scripted run (no LLM) role=${role} date=${date}`, ''];
  try {
    const { tools } = await client.listTools();
    lines.push(`tools/list -> ${tools.map((t) => t.name).join(', ')}`, '');
    for (const [name, args] of [...READS, WRITE]) {
      const r = await client.callTool({ name, arguments: args });
      const text = (r.content as { text?: string }[]).map((c) => c.text ?? '').join('\n');
      lines.push(`$ ${name} ${JSON.stringify(args)}`, r.isError ? `ERROR ${text}` : text, '');
    }
  } finally {
    await client.close();
  }
  await writeFile(join(out, 'transcript.txt'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
