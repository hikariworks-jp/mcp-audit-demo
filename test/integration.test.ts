// Starts the real server as a child process over stdio and talks to it with
// the MCP SDK client, the same way Claude Code or another MCP host would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));

async function connect(role: string) {
  const tmp = await mkdtemp(join(tmpdir(), 'mcp-demo-it-'));
  const env = {
    ...getDefaultEnvironment(),
    MCP_ROLE: role,
    MCP_DRAFTS_DIR: join(tmp, 'drafts'),
    MCP_AUDIT_LOG: join(tmp, 'audit.jsonl'),
  };
  const transport = new StdioClientTransport({ command: process.execPath, args: [MAIN], env, stderr: 'pipe' });
  const client = new Client({ name: 'integration-test', version: '0.0.0' });
  await client.connect(transport);
  return { client, tmp };
}

function text(result: Awaited<ReturnType<Client['callTool']>>): string {
  const first = (result.content as { type: string; text?: string }[])[0];
  return first?.text ?? '';
}

test('operator: list -> read -> check -> save draft over stdio', async () => {
  const { client, tmp } = await connect('operator');
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 6);
    const save = tools.find((t) => t.name === 'save_reply_draft');
    assert.deepEqual(save?.inputSchema.required, ['inquiry_id', 'subject', 'body']);

    const list = await client.callTool({ name: 'list_inquiries', arguments: {} });
    assert.equal(list.isError, false);
    assert.match(text(list), /Q-001/);

    const order = await client.callTool({ name: 'get_order', arguments: { order_id: 'O-1018' } });
    assert.match(text(order), /"status": "出荷準備中"/);

    const stock = await client.callTool({ name: 'check_inventory', arguments: { product_ids: ['P-007'] } });
    assert.match(text(stock), /"available": 8/);

    const saved = await client.callTool({
      name: 'save_reply_draft',
      arguments: { inquiry_id: 'Q-001', subject: 'Re: 納期', body: '本文' },
    });
    assert.equal(saved.isError, false, text(saved));
    assert.deepEqual(await readdir(join(tmp, 'drafts')), ['Q-001-reply.md']);

    const log = (await readFile(join(tmp, 'audit.jsonl'), 'utf8')).trim().split('\n');
    assert.equal(log.length, 5);
  } finally {
    await client.close();
  }
});

test('viewer: write tool is hidden and a direct call is denied', async () => {
  const { client, tmp } = await connect('viewer');
  try {
    const { tools } = await client.listTools();
    assert.ok(!tools.some((t) => t.name === 'save_reply_draft'));
    const r = await client.callTool({
      name: 'save_reply_draft',
      arguments: { inquiry_id: 'Q-001', subject: 'x', body: 'y' },
    });
    assert.equal(r.isError, true);
    assert.match(text(r), /denied/);
    const log = await readFile(join(tmp, 'audit.jsonl'), 'utf8');
    assert.match(log, /"decision":"denied"/);
  } finally {
    await client.close();
  }
});

test('schema violations come back as tool errors, not crashes', async () => {
  const { client } = await connect('viewer');
  try {
    const r = await client.callTool({ name: 'search_orders', arguments: { limit: 500 } });
    assert.equal(r.isError, true);
    assert.match(text(r), /^invalid: limit/);
    const ok = await client.callTool({ name: 'list_inquiries', arguments: {} });
    assert.equal(ok.isError, false);
  } finally {
    await client.close();
  }
});
