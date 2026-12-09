// SQLite setup: schema + one-time seed from data/products.json
const { DatabaseSync } = require('node:sqlite'); // built-in, Node >= 22.13 (no install needed)
const path = require('path');

function openDb(file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'marketplace.db')) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS sellers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL,
      seller_id INTEGER NOT NULL REFERENCES sellers(id),
      category TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      stock INTEGER NOT NULL CHECK (stock >= 0),
      image TEXT);
    CREATE TABLE IF NOT EXISTS cart_items (
      cart_id TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id),
      qty INTEGER NOT NULL CHECK (qty > 0),
      PRIMARY KEY (cart_id, product_id));
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cart_id TEXT NOT NULL,
      subtotal INTEGER NOT NULL, gst INTEGER NOT NULL, total INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      product_id INTEGER NOT NULL, name TEXT NOT NULL, seller TEXT NOT NULL,
      price INTEGER NOT NULL, qty INTEGER NOT NULL, line_total INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
  `);

  if (db.prepare('SELECT COUNT(*) c FROM products').get().c === 0) {
    const seed = require('../data/products.json');
    const addSeller = db.prepare('INSERT OR IGNORE INTO sellers(name) VALUES (?)');
    const sellerId = db.prepare('SELECT id FROM sellers WHERE name = ?');
    const addProduct = db.prepare('INSERT INTO products(id,name,seller_id,category,price,stock,image) VALUES (?,?,?,?,?,?,?)');
    db.exec('BEGIN');
    try {
      for (const p of seed) {
        addSeller.run(p.seller);
        addProduct.run(p.id, p.name, sellerId.get(p.seller).id, p.category, p.price, p.stock, p.image);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return db;
}
module.exports = { openDb };
