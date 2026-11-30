import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Role } from './config.ts';
import { Gate, visibleTools } from './gate.ts';

export const SERVER_NAME = 'wholesale-demo';

function toInputSchema(schema: z.ZodObject) {
  const json = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
  delete json.$schema;
  return { ...json, type: 'object' as const };
}

/**
 * Builds the MCP server on the SDK's low-level Server class instead of
 * McpServer.registerTool: McpServer validates arguments before the tool
 * callback runs, so schema-rejected and unknown-tool calls would never reach
 * the audit log. Here every tools/call goes through Gate.
 */
export function createServer(gate: Gate, role: Role): Server {
  const server = new Server({ name: SERVER_NAME, version: '0.1.0' }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: visibleTools(role).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: toInputSchema(t.schema),
      annotations: { readOnlyHint: t.access === 'read', destructiveHint: false, openWorldHint: false },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await gate.call(request.params.name, request.params.arguments);
    return { content: [{ type: 'text' as const, text: result.text }], isError: result.isError };
  });

  return server;
}
