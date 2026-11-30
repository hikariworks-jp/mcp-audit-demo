import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Role } from './config.ts';
import { maskArgs } from './mask.ts';

export type Decision = 'allowed' | 'denied' | 'invalid' | 'error';

export interface AuditEntry {
  ts: string;
  role: Role;
  tool: string;
  phase: 'request' | 'result';
  args: unknown;
  decision: Decision;
  result_count?: number;
  reason?: string;
}

export interface AuditSink {
  append(entry: AuditEntry): Promise<void>;
}

/** Appends one JSON line per entry. Arguments are masked before writing. */
export class JsonlAuditLog implements AuditSink {
  private readonly path: string;
  private ready: Promise<string | undefined> | undefined;

  constructor(path: string) {
    this.path = path;
  }

  async append(entry: AuditEntry): Promise<void> {
    this.ready ??= mkdir(dirname(this.path), { recursive: true });
    await this.ready;
    const line = JSON.stringify({ ...entry, args: maskArgs(entry.args) });
    await appendFile(this.path, `${line}\n`, { encoding: 'utf8', mode: 0o600 });
  }
}

export class AuditUnavailableError extends Error {
  constructor(cause: unknown) {
    super('audit log could not be written; the request was not served', { cause });
    this.name = 'AuditUnavailableError';
  }
}
