import { z } from 'zod';
import type { Config } from './config.ts';
import type { Inquiry, Order, Store } from './store.ts';
import { maskEmail, maskText } from './mask.ts';
import { resolveDraftPath, writeDraft } from './drafts.ts';

export const MAX_RESULTS = 20;

export interface ToolContext {
  store: Store;
  config: Config;
}

export interface ToolOutput {
  payload: Record<string, unknown>;
  count: number;
}

export interface ToolDef<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  access: 'read' | 'write';
  schema: S;
  run(ctx: ToolContext, args: z.infer<S>): Promise<ToolOutput>;
}

const inquiryId = z.string().regex(/^Q-\d{3}$/, 'expected an id like Q-001');
const orderId = z.string().regex(/^O-\d{4}$/, 'expected an id like O-1001');
const customerId = z.string().regex(/^C-\d{3}$/, 'expected an id like C-001');
const productId = z.string().regex(/^P-\d{3}$/, 'expected an id like P-001');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const limit = z.number().int().min(1).max(MAX_RESULTS).default(10);

function customerName(store: Store, id: string): string {
  return store.customers.get(id)?.name ?? '(不明)';
}

function inquirySummary(ctx: ToolContext, q: Inquiry) {
  return {
    id: q.id,
    received_at: q.received_at,
    customer_id: q.customer_id,
    customer_name: customerName(ctx.store, q.customer_id),
    subject: q.subject,
    status: q.status,
  };
}

function orderSummary(ctx: ToolContext, o: Order) {
  return {
    id: o.id,
    customer_id: o.customer_id,
    customer_name: customerName(ctx.store, o.customer_id),
    ordered_at: o.ordered_at,
    status: o.status,
    planned_ship_date: o.planned_ship_date,
    line_count: o.lines.length,
  };
}

function findInquiry(ctx: ToolContext, id: string): Inquiry {
  const q = ctx.store.inquiries.find((x) => x.id === id);
  if (!q) throw new NotFoundError(`inquiry ${id} not found`);
  return q;
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

const listInquiriesSchema = z
  .object({ status: z.enum(['open', 'all']).default('open'), limit })
  .strict();

const listInquiries: ToolDef<typeof listInquiriesSchema> = {
  name: 'list_inquiries',
  title: '問い合わせの一覧',
  description: 'List customer inquiries (newest first). Contact details are not included.',
  access: 'read',
  schema: listInquiriesSchema,
  async run(ctx, args) {
    const all = ctx.store.inquiries
      .filter((q) => args.status === 'all' || q.status === 'open')
      .sort((a, b) => b.received_at.localeCompare(a.received_at));
    const items = all.slice(0, args.limit).map((q) => inquirySummary(ctx, q));
    return { payload: { items, total: all.length, truncated: all.length > items.length }, count: items.length };
  },
};

const getInquirySchema = z.object({ inquiry_id: inquiryId }).strict();

const getInquiry: ToolDef<typeof getInquirySchema> = {
  name: 'get_inquiry',
  title: '問い合わせの本文',
  description:
    'Get one inquiry with its body. The sender address and any phone numbers or e-mail addresses in the body are masked.',
  access: 'read',
  schema: getInquirySchema,
  async run(ctx, args) {
    const q = findInquiry(ctx, args.inquiry_id);
    const payload = { ...inquirySummary(ctx, q), from: maskEmail(q.from), body: maskText(q.body) };
    return { payload, count: 1 };
  },
};

const searchOrdersSchema = z
  .object({
    customer_id: customerId.optional(),
    product_id: productId.optional(),
    status: z.enum(['受付済', '出荷準備中', '出荷済']).optional(),
    ordered_from: isoDate.optional(),
    ordered_to: isoDate.optional(),
    limit,
  })
  .strict();

const searchOrders: ToolDef<typeof searchOrdersSchema> = {
  name: 'search_orders',
  title: '注文の検索',
  description: `Search orders by customer, product, status or order date. Returns at most ${MAX_RESULTS} summaries (newest first).`,
  access: 'read',
  schema: searchOrdersSchema,
  async run(ctx, a) {
    const hits = ctx.store.orders
      .filter((o) => !a.customer_id || o.customer_id === a.customer_id)
      .filter((o) => !a.product_id || o.lines.some((l) => l.product_id === a.product_id))
      .filter((o) => !a.status || o.status === a.status)
      .filter((o) => !a.ordered_from || o.ordered_at >= a.ordered_from)
      .filter((o) => !a.ordered_to || o.ordered_at <= a.ordered_to)
      .sort((x, y) => y.ordered_at.localeCompare(x.ordered_at) || y.id.localeCompare(x.id));
    const items = hits.slice(0, a.limit).map((o) => orderSummary(ctx, o));
    return { payload: { items, total: hits.length, truncated: hits.length > items.length }, count: items.length };
  },
};

const getOrderSchema = z.object({ order_id: orderId }).strict();

const getOrder: ToolDef<typeof getOrderSchema> = {
  name: 'get_order',
  title: '注文の明細',
  description: 'Get one order with its lines. Customer contact details are not included.',
  access: 'read',
  schema: getOrderSchema,
  async run(ctx, args) {
    const o = ctx.store.orders.find((x) => x.id === args.order_id);
    if (!o) throw new NotFoundError(`order ${args.order_id} not found`);
    const lines = o.lines.map((l) => ({
      ...l,
      product_name: ctx.store.products.get(l.product_id)?.name ?? '(不明)',
      unit: ctx.store.products.get(l.product_id)?.unit ?? '',
    }));
    return { payload: { ...orderSummary(ctx, o), lines }, count: 1 };
  },
};

const checkInventorySchema = z
  .object({ product_ids: z.array(productId).min(1).max(10) })
  .strict();

const checkInventory: ToolDef<typeof checkInventorySchema> = {
  name: 'check_inventory',
  title: '在庫の確認',
  description:
    'Check stock for up to 10 products. available = on_hand - reserved (reserved = quantity in orders not yet shipped).',
  access: 'read',
  schema: checkInventorySchema,
  async run(ctx, args) {
    const ids = [...new Set(args.product_ids)];
    const items = ids.map((id) => {
      const p = ctx.store.products.get(id);
      if (!p) return { product_id: id, found: false };
      return {
        product_id: id,
        found: true,
        name: p.name,
        unit: p.unit,
        on_hand: p.on_hand,
        reserved: p.reserved,
        available: p.on_hand - p.reserved,
        next_arrival: p.next_arrival,
      };
    });
    return { payload: { items }, count: items.filter((i) => i.found).length };
  },
};

const saveReplyDraftSchema = z
  .object({
    inquiry_id: inquiryId,
    subject: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(4000),
    file_name: z.string().max(80).optional(),
  })
  .strict();

const saveReplyDraft: ToolDef<typeof saveReplyDraftSchema> = {
  name: 'save_reply_draft',
  title: '返信の下書きを保存',
  description:
    'Save a reply draft for an inquiry as a Markdown file in the drafts folder. Nothing is sent. The recipient is filled in from the inquiry by the server. Existing drafts are not overwritten.',
  access: 'write',
  schema: saveReplyDraftSchema,
  async run(ctx, args) {
    const q = findInquiry(ctx, args.inquiry_id);
    const fileName = args.file_name ?? `${q.id}-reply.md`;
    const path = await resolveDraftPath(ctx.config.draftsDir, fileName);
    const content = [
      `<!-- draft: not sent. role=${ctx.config.role} -->`,
      `To: ${q.from}`,
      `Subject: ${args.subject}`,
      `In-Reply-To-Inquiry: ${q.id}`,
      '',
      args.body,
      '',
    ].join('\n');
    await writeDraft(path, content);
    const payload = { saved: true, file: `drafts/${fileName}`, to: maskEmail(q.from), sent: false };
    return { payload, count: 1 };
  },
};

export const TOOLS: ToolDef[] = [
  listInquiries,
  getInquiry,
  searchOrders,
  getOrder,
  checkInventory,
  saveReplyDraft,
] as unknown as ToolDef[];
