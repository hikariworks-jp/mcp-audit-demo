import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Role } from '../src/config.ts';
import { loadStore } from '../src/store.ts';
import { JsonlAuditLog, type AuditEntry, type AuditSink } from '../src/audit.ts';
import { Gate } from '../src/gate.ts';

export const DATA_DIR = fileURLToPath(new URL('../data', import.meta.url));

export class FailingAuditSink implements AuditSink {
  async append(): Promise<void> {
    throw new Error('disk full (simulated)');
  }
}

export async function setup(role: Role, sink?: AuditSink) {
  const tmp = await mkdtemp(join(tmpdir(), 'mcp-demo-test-'));
  const draftsDir = join(tmp, 'drafts');
  const auditLogPath = join(tmp, 'logs', 'audit.jsonl');
  const config = { role, dataDir: DATA_DIR, draftsDir, auditLogPath };
  const store = await loadStore(DATA_DIR);
  const gate = new Gate({ store, config }, sink ?? new JsonlAuditLog(auditLogPath));
  async function readLog(): Promise<AuditEntry[]> {
    const text = await readFile(auditLogPath, 'utf8').catch(() => '');
    return text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as AuditEntry);
  }
  return { tmp, draftsDir, auditLogPath, gate, store, readLog };
}

export function json(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}
