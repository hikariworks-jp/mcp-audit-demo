import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { visibleTools } from '../src/gate.ts';
import { loadConfig } from '../src/config.ts';
import { FailingAuditSink, json, setup } from './helpers.ts';

const draft = { inquiry_id: 'Q-001', subject: 'Re: 納期', body: '出荷予定は 12月2日です。' };

test('viewer does not see write tools; operator sees all six', () => {
  assert.deepEqual(visibleTools('viewer').map((t) => t.name), [
    'list_inquiries', 'get_inquiry', 'search_orders', 'get_order', 'check_inventory',
  ]);
  assert.equal(visibleTools('operator').length, 6);
});

test('viewer calling save_reply_draft is denied, logged, and writes nothing', async () => {
  const { gate, draftsDir, readLog } = await setup('viewer');
  const r = await gate.call('save_reply_draft', draft);
  assert.equal(r.isError, true);
  assert.match(r.text, /^denied: role "viewer"/);
  assert.deepEqual(await readdir(draftsDir).catch(() => []), []);
  const [entry] = await readLog();
  assert.equal(entry?.decision, 'denied');
  assert.equal(entry?.role, 'viewer');
});

test('operator saves a draft inside drafts/ with the recipient filled by the server', async () => {
  const { gate, draftsDir, readLog } = await setup('operator');
  const r = await gate.call('save_reply_draft', draft);
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(json(r.text), { saved: true, file: 'drafts/Q-001-reply.md', to: 'b***@example.com', sent: false });
  const text = await readFile(join(draftsDir, 'Q-001-reply.md'), 'utf8');
  assert.match(text, /^To: buyer-c@example\.com$/m);
  const log = await readLog();
  assert.deepEqual(log.map((e) => [e.phase, e.decision]), [['request', 'allowed'], ['result', 'allowed']]);
  assert.equal((log[0]?.args as { body: string }).body, `<${draft.body.length} chars>`);
});

test('an existing draft is not overwritten', async () => {
  const { gate } = await setup('operator');
  await gate.call('save_reply_draft', draft);
  const r = await gate.call('save_reply_draft', draft);
  assert.equal(r.isError, true);
  assert.match(r.text, /already exists/);
});

for (const bad of ['../escape.md', '/tmp/x.md', 'a/b.md', '..', '.hidden.md', 'x.txt', 'a\\..\\b.md']) {
  test(`file_name ${JSON.stringify(bad)} is rejected`, async () => {
    const { gate, tmp, readLog } = await setup('operator');
    const r = await gate.call('save_reply_draft', { ...draft, file_name: bad });
    assert.equal(r.isError, true);
    assert.match(r.text, /^denied: file_name/);
    assert.deepEqual(await readdir(tmp), ['logs']);
    assert.equal((await readLog()).at(-1)?.decision, 'denied');
  });
}

test('a symlinked drafts directory is resolved before the check', async () => {
  const { gate, draftsDir, tmp } = await setup('operator');
  const real = join(tmp, 'real-drafts');
  await mkdir(real);
  await symlink(real, draftsDir);
  const r = await gate.call('save_reply_draft', { ...draft, file_name: 'ok-name.md' });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(await readdir(real), ['ok-name.md']);
});

const invalidCases: [string, Record<string, unknown>][] = [
  ['list_inquiries', { limit: 21 }],
  ['list_inquiries', { limit: 0 }],
  ['list_inquiries', { extra: true }],
  ['search_orders', { customer_id: "C-001' OR 1=1" }],
  ['search_orders', { ordered_from: '2026/11/01' }],
  ['check_inventory', { product_ids: [] }],
  ['check_inventory', { product_ids: Array.from({ length: 11 }, () => 'P-001') }],
  ['get_order', { order_id: 1024 }],
  ['save_reply_draft', { ...draft, body: 'x'.repeat(4001) }],
  ['save_reply_draft', { ...draft, subject: '' }],
];
for (const [tool, args] of invalidCases) {
  test(`${tool} rejects ${JSON.stringify(args).slice(0, 60)}`, async () => {
    const { gate, readLog } = await setup('operator');
    const r = await gate.call(tool, args);
    assert.equal(r.isError, true);
    assert.match(r.text, /^invalid: /);
    assert.equal((await readLog()).at(-1)?.decision, 'invalid');
  });
}

test('unknown tools are denied and logged', async () => {
  const { gate, readLog } = await setup('operator');
  const r = await gate.call('delete_order', { order_id: 'O-1001' });
  assert.match(r.text, /^denied: unknown tool/);
  assert.equal((await readLog())[0]?.tool, 'delete_order');
});

test('audit entries mask e-mail addresses in arguments', async () => {
  const { gate, auditLogPath } = await setup('operator');
  await gate.call('save_reply_draft', { ...draft, subject: 'cc buyer-c@example.com' });
  const raw = await readFile(auditLogPath, 'utf8');
  assert.doesNotMatch(raw, /buyer-c@example\.com/);
  assert.match(raw, /b\*\*\*@example\.com/);
  const first = JSON.parse(raw.split('\n')[0] ?? '{}') as Record<string, unknown>;
  for (const k of ['ts', 'role', 'tool', 'phase', 'args', 'decision']) assert.ok(k in first, k);
});

test('read results carry result_count in the audit log', async () => {
  const { gate, readLog } = await setup('viewer');
  await gate.call('search_orders', { customer_id: 'C-003' });
  const [entry] = await readLog();
  assert.equal(entry?.decision, 'allowed');
  assert.equal(typeof entry?.result_count, 'number');
});

test('when the audit log fails, read results are withheld', async () => {
  const { gate } = await setup('viewer', new FailingAuditSink());
  const r = await gate.call('list_inquiries', {});
  assert.equal(r.isError, true);
  assert.match(r.text, /result was withheld/);
  assert.doesNotMatch(r.text, /Q-00/);
});

test('when the audit log fails, a write is not performed', async () => {
  const { gate, draftsDir } = await setup('operator', new FailingAuditSink());
  const r = await gate.call('save_reply_draft', draft);
  assert.equal(r.isError, true);
  assert.match(r.text, /nothing was written/);
  assert.deepEqual(await readdir(draftsDir).catch(() => []), []);
});

test('loadConfig refuses a missing or unknown role', () => {
  assert.throws(() => loadConfig({}), /MCP_ROLE/);
  assert.throws(() => loadConfig({ MCP_ROLE: 'admin' }), /MCP_ROLE/);
  assert.equal(loadConfig({ MCP_ROLE: 'viewer' }).role, 'viewer');
});
