import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { Product, DbProduct } from './types';

const DB_PATH = path.join(__dirname, '..', 'data', 'cache.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

// Ensure table exists + migrate
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    price TEXT DEFAULT '',
    link TEXT DEFAULT '',
    marketplace TEXT DEFAULT '',
    rating REAL DEFAULT 0,
    category TEXT DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(url_hash, name, link)
  );
  CREATE INDEX IF NOT EXISTS idx_products_url_hash ON products(url_hash);
`);
try { db.exec(`ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''`); } catch {}

// Categories table
db.exec(`
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );
`);
// Seed default categories
db.exec(`
  INSERT OR IGNORE INTO categories (name) VALUES
    ('Телефоны'), ('Брюки'), ('Электроника'), ('Одежда'),
    ('Авто'), ('Недвижимость'), ('Услуги'), ('Мебель'),
    ('Спорт'), ('Красота'), ('Детям'), ('Поиск');
`);

// Price changes table (persistent across restarts)
db.exec(`
  CREATE TABLE IF NOT EXISTS price_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    link TEXT NOT NULL,
    old_price TEXT NOT NULL,
    new_price TEXT NOT NULL,
    discount_pct REAL DEFAULT 0,
    discount_abs REAL DEFAULT 0,
    marketplace TEXT DEFAULT '',
    detected_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
// Migrate: add discount_abs if missing
try { db.exec(`ALTER TABLE price_changes ADD COLUMN discount_abs REAL DEFAULT 0`); } catch {}

// Users table
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    plan TEXT DEFAULT 'free',
    plan_from TEXT DEFAULT '',
    plan_until TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Add plan_from if missing
try { db.exec(`ALTER TABLE users ADD COLUMN plan_from TEXT DEFAULT ''`); } catch {}

// Auto-categorize products with empty category
function extractCategoryFromLink(link: string): string {
  try {
    const url = new URL(link);
    // Avito: /salavat/telefony/ → telefony
    if (url.hostname.includes('avito.ru')) {
      const segs = url.pathname.split('/').filter(Boolean);
      if (segs.length >= 2) return decodeURIComponent(segs[1]);
    }
    // Wildberries: /catalog/smartfony/ → smartfony
    const m = url.pathname.match(/\/catalog\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    // Ozon: /category/smartfony/ → smartfony  
    const m2 = url.pathname.match(/\/category\/([^/]+)/);
    if (m2) return decodeURIComponent(m2[1]);
  } catch {}
  return '';
}
const rowsToCategorize = db.prepare("SELECT id, link FROM products WHERE category = '' OR category IS NULL").all() as any[];
for (const r of rowsToCategorize) {
  const cat = extractCategoryFromLink(r.link);
  if (cat) {
    db.prepare("UPDATE products SET category = ? WHERE id = ?").run(cat, r.id);
  }
}

// Note: bot/promo product filtering is handled during parsing in python_worker.py
// No startup DELETE — it was destroying legitimate products with common words in names

// Note: bot/promo product filtering is handled during parsing in python_worker.py
// No startup DELETE — it was destroying legitimate products with common words in names

const insertStmt = db.prepare(`
  INSERT INTO products (url_hash, name, price, link, marketplace, rating, category, updated_at)
  VALUES (@url_hash, @name, @price, @link, @marketplace, @rating, @category, datetime('now'))
  ON CONFLICT(url_hash, name, link) DO UPDATE SET
    price = excluded.price,
    rating = excluded.rating,
    category = excluded.category,
    updated_at = datetime('now')
`);

const selectStmt = db.prepare('SELECT * FROM products WHERE url_hash = ? ORDER BY id');

const deleteStmt = db.prepare('DELETE FROM products WHERE url_hash = ?');

export function getCached(key: string): Product[] | null {
  const rows = selectStmt.all(key) as any[];
  if (!rows.length) return null;
  return rows.map(r => ({
    name: r.name,
    price: r.price,
    link: r.link,
    marketplace: r.marketplace,
    rating: r.rating,
    category: r.category || '',
    updatedAt: r.updated_at,
  }));
}

export function setCache(key: string, products: Product[]): void {
  const tx = db.transaction(() => {
    deleteStmt.run(key);
    for (const p of products) {
      insertStmt.run({
        url_hash: key,
        name: p.name,
        price: p.price,
        link: p.link,
        marketplace: p.marketplace,
        rating: p.rating || 0,
        category: p.category || '',
      });
    }
  });
  tx();
}

export function getExistingKeys(key: string): Set<string> {
  const rows = selectStmt.all(key) as any[];
  return new Set(rows.map(r => (r.name + '|||' + r.link).toLowerCase().trim()));
}

export function getExistingLinks(key: string): string[] {
  const rows = selectStmt.all(key) as any[];
  return rows.map(r => r.link).filter(Boolean);
}

export function overwriteIntoCache(key: string, freshProducts: Product[]): Product[] {
  const tx = db.transaction(() => {
    for (const p of freshProducts) {
      insertStmt.run({
        url_hash: key,
        name: p.name,
        price: p.price,
        link: p.link,
        marketplace: p.marketplace,
        rating: p.rating || 0,
        category: p.category || '',
      });
    }
    // Return all products for this url_hash
    return selectStmt.all(key) as any[];
  });
  const rows = tx() as any[];
  return rows.map(r => ({
    name: r.name,
    price: r.price,
    link: r.link,
    marketplace: r.marketplace,
    rating: r.rating,
    category: r.category || '',
    updatedAt: r.updated_at,
  }));
}

export function getCacheSize(): number {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as any;
  return row?.cnt ?? 0;
}

const updateByLinkStmt = db.prepare(`
  UPDATE products SET price = ?, rating = ?, updated_at = datetime('now')
  WHERE link = ?
`);

export function updateProductByLink(link: string, price: string, rating: number): void {
  updateByLinkStmt.run(price, rating, link);
}

const getByLinkStmt = db.prepare('SELECT * FROM products WHERE link = ? LIMIT 1');

export function getProductByLink(link: string): Product | null {
  const r = getByLinkStmt.get(link) as any;
  if (!r) return null;
  return {
    name: r.name,
    price: r.price,
    link: r.link,
    marketplace: r.marketplace,
    rating: r.rating,
    category: r.category || '',
    updatedAt: r.updated_at,
  };
}

// Close DB on exit
process.on('exit', () => db.close());

export function getAllCached(): Product[] {
  const rows = db.prepare('SELECT * FROM products ORDER BY id').all() as any[];
  return rows.map(r => ({
    name: r.name,
    price: r.price,
    link: r.link,
    marketplace: r.marketplace,
    rating: r.rating,
    category: r.category || '',
    updatedAt: r.updated_at,
  }));
}

export function getCategories(): string[] {
  // All predefined categories from the categories table
  const allCats = db.prepare("SELECT name FROM categories ORDER BY name").all() as any[];
  const allCatNames: string[] = allCats.map(r => r.name);
  // Any categories from products that aren't in the predefined list (exclude numeric IDs)
  const productCats = db.prepare(
    "SELECT DISTINCT category FROM products WHERE category != '' AND category NOT IN (SELECT name FROM categories) AND category NOT GLOB '[0-9]*' ORDER BY category"
  ).all() as any[];
  const productCatNames: string[] = productCats.map(r => r.category);
  // Merge and deduplicate
  return [...new Set([...allCatNames, ...productCatNames])];
}

// === CRUD for DB management UI ===

const allRowsStmt = db.prepare('SELECT * FROM products ORDER BY id');
const rowByIdStmt = db.prepare('SELECT * FROM products WHERE id = ?');
const deleteRowStmt = db.prepare('DELETE FROM products WHERE id = ?');
const updateRowStmt = db.prepare(`
  UPDATE products SET name = ?, price = ?, link = ?, marketplace = ?, rating = ?, category = ?, updated_at = datetime('now')
  WHERE id = ?
`);
const addRowStmt = db.prepare(`
  INSERT INTO products (url_hash, name, price, link, marketplace, rating, category, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  ON CONFLICT(url_hash, name, link) DO UPDATE SET
    price = excluded.price,
    marketplace = excluded.marketplace,
    rating = excluded.rating,
    category = CASE WHEN excluded.category != '' THEN excluded.category ELSE products.category END,
    updated_at = datetime('now')
`);

export function getAllRows(): DbProduct[] {
  const rows = allRowsStmt.all() as any[];
  return rows.map(r => ({
    id: r.id,
    url_hash: r.url_hash,
    name: r.name,
    price: r.price,
    link: r.link,
    marketplace: r.marketplace,
    rating: r.rating,
    category: r.category || '',
    updatedAt: r.updated_at,
  }));
}

export function deleteRow(id: number): void {
  deleteRowStmt.run(id);
}

export function updateRow(id: number, data: { name: string; price: string; link: string; marketplace: string; rating: number; category: string }): void {
  updateRowStmt.run(data.name, data.price, data.link, data.marketplace, data.rating, data.category, id);
}

export function addRow(data: { name: string; price: string; link: string; marketplace: string; rating: number; category: string }): number {
  const hash = require('crypto').createHash('md5').update(data.link).digest('hex').slice(0, 12);
  const result = addRowStmt.run(hash, data.name, data.price, data.link, data.marketplace, data.rating, data.category);
  return result.lastInsertRowid as number;
}

// === Price changes (persistent) ===

export function savePriceChange(change: { name: string; link: string; oldPrice: string; newPrice: string; marketplace: string }): void {
  const oldNum = parseFloat(change.oldPrice.replace(/[^\d.,]/g, '').replace(',', '.'));
  const newNum = parseFloat(change.newPrice.replace(/[^\d.,]/g, '').replace(',', '.'));
  const discountPct = (!isNaN(oldNum) && !isNaN(newNum) && oldNum > 0) ? Math.round((1 - newNum / oldNum) * 100) : 0;
  const discountAbs = (!isNaN(oldNum) && !isNaN(newNum)) ? Math.round(oldNum - newNum) : 0;
  db.prepare(`INSERT INTO price_changes (name, link, old_price, new_price, discount_pct, discount_abs, marketplace) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(change.name, change.link, change.oldPrice, change.newPrice, discountPct, discountAbs, change.marketplace);
}

export function getPriceChanges(): Array<{ name: string; link: string; oldPrice: string; newPrice: string; discountPct: number; discountAbs: number; marketplace: string; detectedAt: string }> {
  const rows = db.prepare('SELECT * FROM price_changes ORDER BY discount_abs DESC, detected_at DESC').all() as any[];
  return rows.map(r => ({
    name: r.name,
    link: r.link,
    oldPrice: r.old_price,
    newPrice: r.new_price,
    discountPct: r.discount_pct,
    discountAbs: r.discount_abs || 0,
    marketplace: r.marketplace,
    detectedAt: r.detected_at,
  }));
}

// === Users ===

export function createUser(login: string, passwordHash: string): number {
  const now = new Date().toISOString();
  const until = new Date(Date.now() + 5 * 86400000).toISOString();
  const result = db.prepare('INSERT INTO users (login, password, plan, plan_from, plan_until) VALUES (?, ?, ?, ?, ?)').run(login, passwordHash, 'free', now, until);
  return result.lastInsertRowid as number;
}

export function getUserByLogin(login: string): { id: number; login: string; password: string; plan: string; plan_from: string; plan_until: string; created_at: string } | undefined {
  return db.prepare('SELECT * FROM users WHERE login = ?').get(login) as any;
}

export function updateUserPlan(userId: number, plan: string, until: string): void {
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET plan = ?, plan_from = ?, plan_until = ? WHERE id = ?').run(plan, now, until, userId);
}
