import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, setup } from './helpers.ts';

const FULL_EMAIL = /buyer-[a-j]@example\.com/;
const FULL_PHONE = /000-0000-00\d\d/;

test('list_inquiries returns the three open inquiries, newest first, without contacts', async () => {
  const { gate } = await setup('viewer');
  const r = await gate.call('list_inquiries', {});
  assert.equal(r.isError, false);
  const out = json(r.text) as { items: { id: string }[]; total: number; truncated: boolean };
  assert.deepEqual(out.items.map((i) => i.id), ['Q-003', 'Q-002', 'Q-001']);
  assert.equal(out.truncated, false);
  assert.doesNotMatch(r.text, FULL_EMAIL);
});

test('list_inquiries honours limit and reports truncation', async () => {
  const { gate } = await setup('viewer');
  const out = json((await gate.call('list_inquiries', { limit: 1 })).text);
  assert.equal((out.items as unknown[]).length, 1);
  assert.equal(out.truncated, true);
});

test('get_inquiry masks the sender and phone numbers in the body', async () => {
  const { gate } = await setup('viewer');
  const r = await gate.call('get_inquiry', { inquiry_id: 'Q-003' });
  const out = json(r.text);
  assert.equal(out.from, 'b***@example.com');
  assert.match(String(out.body), /\*\*\*-\*\*\*\*-0008/);
  assert.doesNotMatch(r.text, FULL_PHONE);
  assert.doesNotMatch(r.text, FULL_EMAIL);
});

test('get_inquiry on a missing id is an error', async () => {
  const { gate } = await setup('viewer');
  const r = await gate.call('get_inquiry', { inquiry_id: 'Q-999' });
  assert.equal(r.isError, true);
  assert.match(r.text, /not found/);
});

test('search_orders filters by customer and product', async () => {
  const { gate } = await setup('viewer');
  const out = json((await gate.call('search_orders', { customer_id: 'C-005', product_id: 'P-007' })).text);
  const ids = (out.items as { id: string }[]).map((i) => i.id);
  assert.ok(ids.includes('O-1013'));
  for (const id of ids) assert.match(id, /^O-\d{4}$/);
});

test('search_orders caps results at the limit and reports the total', async () => {
  const { gate } = await setup('viewer');
  const out = json((await gate.call('search_orders', { limit: 20 })).text);
  assert.equal((out.items as unknown[]).length, 20);
  assert.equal(out.total, 30);
  assert.equal(out.truncated, true);
});

test('get_order returns lines with product names and no contact details', async () => {
  const { gate } = await setup('viewer');
  const r = await gate.call('get_order', { order_id: 'O-1024' });
  const out = json(r.text) as { customer_id: string; lines: { product_id: string; product_name: string }[] };
  assert.equal(out.customer_id, 'C-008');
  assert.deepEqual(out.lines.map((l) => l.product_id), ['P-010', 'P-011']);
  assert.ok(out.lines.every((l) => l.product_name.length > 0));
  assert.doesNotMatch(r.text, FULL_EMAIL);
  assert.doesNotMatch(r.text, FULL_PHONE);
});

test('check_inventory computes available and flags unknown products', async () => {
  const { gate } = await setup('viewer');
  const out = json((await gate.call('check_inventory', { product_ids: ['P-007', 'P-099'] })).text);
  const [p7, missing] = out.items as Record<string, unknown>[];
  assert.equal(p7?.available, (p7?.on_hand as number) - (p7?.reserved as number));
  assert.deepEqual(p7?.next_arrival, { date: '2026-12-08', quantity: 60 });
  assert.deepEqual(missing, { product_id: 'P-099', found: false });
});
