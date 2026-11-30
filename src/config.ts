import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export type Role = 'viewer' | 'operator';

export interface Config {
  role: Role;
  dataDir: string;
  draftsDir: string;
  auditLogPath: string;
}

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Reads settings from environment variables.
 * MCP_ROLE is required: an unset or unknown role stops the server instead of
 * silently falling back to some default permission.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const role = env.MCP_ROLE;
  if (role !== 'viewer' && role !== 'operator') {
    throw new Error('MCP_ROLE must be "viewer" or "operator"');
  }
  return {
    role,
    dataDir: resolve(repoRoot, env.MCP_DATA_DIR ?? 'data'),
    draftsDir: resolve(repoRoot, env.MCP_DRAFTS_DIR ?? 'drafts'),
    auditLogPath: resolve(repoRoot, env.MCP_AUDIT_LOG ?? 'logs/audit.jsonl'),
  };
}
