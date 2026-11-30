import { z } from 'zod';
import type { Role } from './config.ts';
import type { AuditEntry, AuditSink, Decision } from './audit.ts';
import { NotFoundError, TOOLS, type ToolContext, type ToolDef } from './tools.ts';
import { UnsafePathError } from './drafts.ts';
import { maskText } from './mask.ts';

export interface GateResult {
  isError: boolean;
  text: string;
}

/** Tools the role may see. Write tools are not listed for viewers. */
export function visibleTools(role: Role): ToolDef[] {
  return TOOLS.filter((t) => t.access === 'read' || role === 'operator');
}

function fail(message: string): GateResult {
  return { isError: true, text: message };
}

function zodReason(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ');
}

function classify(err: unknown): { decision: Decision; reason: string } {
  if (err instanceof NotFoundError) return { decision: 'invalid', reason: err.message };
  if (err instanceof UnsafePathError) return { decision: 'denied', reason: err.message };
  if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
    return { decision: 'invalid', reason: 'a draft with this file name already exists' };
  }
  return { decision: 'error', reason: 'internal error' };
}

/**
 * The single entry point for every tool call. Order of checks:
 * role -> input schema -> (write: audit first) -> run -> audit result.
 * If the audit log cannot be written, the caller gets an error, not data.
 */
export class Gate {
  private readonly ctx: ToolContext;
  private readonly audit: AuditSink;

  constructor(ctx: ToolContext, audit: AuditSink) {
    this.ctx = ctx;
    this.audit = audit;
  }

  private async record(entry: Omit<AuditEntry, 'ts' | 'role'>): Promise<boolean> {
    try {
      await this.audit.append({ ts: new Date().toISOString(), role: this.ctx.config.role, ...entry });
      return true;
    } catch (err) {
      console.error(`[audit] append failed: ${(err as Error).message}`);
      return false;
    }
  }

  private async reject(tool: string, args: unknown, decision: Decision, reason: string): Promise<GateResult> {
    await this.record({ tool, phase: 'result', args, decision, reason });
    return fail(`${decision}: ${maskText(reason)}`);
  }

  async call(name: string, rawArgs: unknown): Promise<GateResult> {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) return this.reject(name, rawArgs, 'denied', 'unknown tool');
    if (tool.access === 'write' && this.ctx.config.role !== 'operator') {
      return this.reject(name, rawArgs, 'denied', `role "${this.ctx.config.role}" cannot call write tools`);
    }
    const parsed = tool.schema.safeParse(rawArgs ?? {});
    if (!parsed.success) return this.reject(name, rawArgs, 'invalid', zodReason(parsed.error));

    if (tool.access === 'write') {
      const ok = await this.record({ tool: name, phase: 'request', args: parsed.data, decision: 'allowed' });
      if (!ok) return fail('error: audit log unavailable; nothing was written');
    }
    let out;
    try {
      out = await tool.run(this.ctx, parsed.data);
    } catch (err) {
      const { decision, reason } = classify(err);
      if (decision === 'error') console.error(`[tool] ${name} failed: ${(err as Error).message}`);
      return this.reject(name, parsed.data, decision, reason);
    }
    const ok = await this.record({
      tool: name, phase: 'result', args: parsed.data, decision: 'allowed', result_count: out.count,
    });
    if (!ok) {
      return fail(tool.access === 'write'
        ? 'error: the draft was saved but the audit log could not be written; check the server log'
        : 'error: audit log unavailable; the result was withheld');
    }
    return { isError: false, text: JSON.stringify(out.payload, null, 2) };
  }
}
