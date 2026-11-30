import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Customer {
  id: string;
  name: string;
  contact_name: string;
  email: string;
  phone: string;
}

export interface Product {
  id: string;
  name: string;
  unit: string;
  unit_price: number;
  on_hand: number;
  reserved: number;
  next_arrival: { date: string; quantity: number } | null;
}

export interface OrderLine {
  product_id: string;
  quantity: number;
  unit_price: number;
}

export interface Order {
  id: string;
  customer_id: string;
  ordered_at: string;
  status: string;
  planned_ship_date: string;
  lines: OrderLine[];
}

export interface Inquiry {
  id: string;
  received_at: string;
  customer_id: string;
  from: string;
  subject: string;
  status: 'open' | 'closed';
  body: string;
}

export interface Store {
  customers: Map<string, Customer>;
  products: Map<string, Product>;
  orders: Order[];
  inquiries: Inquiry[];
}

async function readJson<T>(dir: string, name: string): Promise<T> {
  return JSON.parse(await readFile(join(dir, name), 'utf8')) as T;
}

/** Loads the fictional data set. The files are read once at start-up. */
export async function loadStore(dataDir: string): Promise<Store> {
  const [customers, products, orders, inquiries] = await Promise.all([
    readJson<Customer[]>(dataDir, 'customers.json'),
    readJson<Product[]>(dataDir, 'products.json'),
    readJson<Order[]>(dataDir, 'orders.json'),
    readJson<Inquiry[]>(dataDir, 'inquiries.json'),
  ]);
  return {
    customers: new Map(customers.map((c) => [c.id, c])),
    products: new Map(products.map((p) => [p.id, p])),
    orders,
    inquiries,
  };
}
