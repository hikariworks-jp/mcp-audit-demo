import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.ts';
import { loadStore } from './store.ts';
import { JsonlAuditLog } from './audit.ts';
import { Gate } from './gate.ts';
import { createServer } from './server.ts';

// stdout carries the MCP protocol, so all diagnostics go to stderr.
async function main(): Promise<void> {
  const config = loadConfig();
  const store = await loadStore(config.dataDir);
  const gate = new Gate({ store, config }, new JsonlAuditLog(config.auditLogPath));
  const server = createServer(gate, config.role);
  await server.connect(new StdioServerTransport());
  console.error(`[wholesale-demo] started (role=${config.role})`);
}

main().catch((err: unknown) => {
  console.error(`[wholesale-demo] failed to start: ${(err as Error).message}`);
  process.exit(1);
});
