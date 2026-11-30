import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskArgs, maskEmail, maskPhone, maskText } from '../src/mask.ts';

test('maskEmail keeps the first letter and the domain', () => {
  assert.equal(maskEmail('buyer-c@example.com'), 'b***@example.com');
  assert.equal(maskEmail('not-an-address'), '***');
});

test('maskPhone keeps only the last group', () => {
  assert.equal(maskPhone('000-0000-0008'), '***-****-0008');
});

test('maskText masks addresses and phone numbers inside free text', () => {
  const out = maskText('連絡先は 000-0000-0008、メールは buyer-h@example.com です');
  assert.equal(out, '連絡先は ***-****-0008、メールは b***@example.com です');
});

test('maskText leaves ids and dates alone', () => {
  assert.equal(maskText('O-1024 は 2026-12-03 出荷'), 'O-1024 は 2026-12-03 出荷');
});

test('maskArgs reduces body to its length and masks nested strings', () => {
  const out = maskArgs({ subject: 'to a@example.com', body: 'secret text', nested: { tel: '03-1234-5678' } });
  assert.deepEqual(out, {
    subject: 'to a***@example.com',
    body: '<11 chars>',
    nested: { tel: '**-****-5678' },
  });
});

test('maskArgs truncates long strings and arrays', () => {
  const out = maskArgs({ s: 'x'.repeat(300), list: Array.from({ length: 60 }, (_, i) => i) }) as {
    s: string;
    list: number[];
  };
  assert.equal(out.s.length, 201);
  assert.equal(out.list.length, 50);
});
