// Cart + order calculation logic on top of SQLite
const GST_RATE = 18; // percent, simplified as per assessment

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const PRODUCT_SQL = `SELECT p.id, p.name, s.name AS seller, p.category, p.price, p.stock, p.image
                     FROM products p JOIN sellers s ON s.id = p.seller_id`;

function createStore(db) {
  const getProduct = db.prepare(PRODUCT_SQL + ' WHERE p.id = ?');
  const getQty = db.prepare('SELECT qty FROM cart_items WHERE cart_id = ? AND product_id = ?');
  const upsert = db.prepare(`INSERT INTO cart_items(cart_id, product_id, qty) VALUES (?,?,?)
                             ON CONFLICT(cart_id, product_id) DO UPDATE SET qty = excluded.qty`);
  const del = db.prepare('DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?');
  const cartRows = db.prepare(`SELECT p.id AS productId, p.name, s.name AS seller, p.image, p.price, p.stock, c.qty
                               FROM cart_items c JOIN products p ON p.id = c.product_id
                               JOIN sellers s ON s.id = p.seller_id
                               WHERE c.cart_id = ? ORDER BY s.name, p.name`);

  const findProduct = id => {
    const p = getProduct.get(Number(id));
    if (!p) throw new ApiError(404, 'Product not found');
    return p;
  };
  function validateQty(p, qty) {
    if (!Number.isInteger(qty) || qty < 0) throw new ApiError(400, 'Quantity must be a non-negative integer');
    if (p.stock === 0) throw new ApiError(409, `${p.name} is out of stock`);
    if (qty > p.stock) throw new ApiError(409, `Only ${p.stock} unit(s) of ${p.name} available`);
  }

  const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const insOrder = db.prepare('INSERT INTO orders(cart_id, subtotal, gst, total) VALUES (?,?,?,?)');
  const insItem = db.prepare('INSERT INTO order_items(order_id, product_id, name, seller, price, qty, line_total) VALUES (?,?,?,?,?,?,?)');
  const clearCart = db.prepare('DELETE FROM cart_items WHERE cart_id = ?');
  const getOrder = db.prepare('SELECT id, cart_id, subtotal, gst, total, created_at FROM orders WHERE id = ?');
  const orderItems = db.prepare('SELECT product_id AS productId, name, seller, price, qty, line_total AS lineTotal FROM order_items WHERE order_id = ? ORDER BY seller, name');

  // Seller-wise grouping + subtotal + GST + total
  function calc(cartId) {
    const bySeller = new Map();
    for (const r of cartRows.all(cartId)) {
      if (!bySeller.has(r.seller)) bySeller.set(r.seller, { seller: r.seller, items: [], subtotal: 0 });
      const g = bySeller.get(r.seller);
      const { seller, ...item } = r;
      g.items.push({ ...item, lineTotal: r.price * r.qty });
      g.subtotal += r.price * r.qty;
    }
    let subtotal = 0, gst = 0, itemCount = 0;
    const sellers = [...bySeller.values()].map(g => {
      g.gst = Math.round((g.subtotal * GST_RATE) / 100);
      g.total = g.subtotal + g.gst;
      subtotal += g.subtotal; gst += g.gst;
      itemCount += g.items.reduce((n, i) => n + i.qty, 0);
      return g;
    });
    return { sellers, subtotal, gstRate: GST_RATE, gst, total: subtotal + gst, itemCount };
  }

  return {
    listProducts(category) {
      const rows = (!category || category === 'All')
        ? db.prepare(PRODUCT_SQL + ' ORDER BY p.id').all()
        : db.prepare(PRODUCT_SQL + ' WHERE LOWER(p.category) = LOWER(?) ORDER BY p.id').all(category);
      return rows.map(p => ({ ...p, inStock: p.stock > 0 }));
    },
    listCategories: () => ['All', ...db.prepare('SELECT DISTINCT category FROM products ORDER BY category').all().map(r => r.category)],

    addItem(cartId, productId, qty = 1) {
      const p = findProduct(productId);
      const next = (getQty.get(cartId, p.id)?.qty || 0) + qty;
      validateQty(p, next);
      upsert.run(cartId, p.id, next);
    },
    setQty(cartId, productId, qty) {
      const p = findProduct(productId);
      if (qty === 0) { del.run(cartId, p.id); return; }
      validateQty(p, qty);
      upsert.run(cartId, p.id, qty);
    },
    removeItem: (cartId, productId) => del.run(cartId, Number(productId)),

    calculateOrder: calc,

    // Checkout: validate stock, decrement stock, save order, clear cart - all in ONE transaction
    placeOrder(cartId) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const summary = calc(cartId);
        if (!summary.sellers.length) throw new ApiError(400, 'Cart is empty');
        for (const g of summary.sellers) for (const i of g.items) {
          const p = findProduct(i.productId);
          if (p.stock === 0) throw new ApiError(409, `${p.name} is out of stock`);
          if (decStock.run(i.qty, i.productId, i.qty).changes === 0)
            throw new ApiError(409, `Only ${p.stock} unit(s) of ${p.name} available`);
        }
        const orderId = Number(insOrder.run(cartId, summary.subtotal, summary.gst, summary.total).lastInsertRowid);
        for (const g of summary.sellers) for (const i of g.items)
          insItem.run(orderId, i.productId, i.name, g.seller, i.price, i.qty, i.lineTotal);
        clearCart.run(cartId);
        db.exec('COMMIT');
        return this.getOrder(cartId, orderId);
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },

    getOrder(cartId, orderId) {
      const o = getOrder.get(Number(orderId));
      if (!o || o.cart_id !== cartId) throw new ApiError(404, 'Order not found');
      const bySeller = new Map();
      for (const it of orderItems.all(o.id)) {
        if (!bySeller.has(it.seller)) bySeller.set(it.seller, { seller: it.seller, items: [], subtotal: 0 });
        const g = bySeller.get(it.seller); g.items.push(it); g.subtotal += it.lineTotal;
      }
      const sellers = [...bySeller.values()].map(g => ({ ...g, gst: Math.round(g.subtotal * GST_RATE / 100), total: g.subtotal + Math.round(g.subtotal * GST_RATE / 100) }));
      return { orderId: o.id, createdAt: o.created_at, sellers, subtotal: o.subtotal, gstRate: GST_RATE, gst: o.gst, total: o.total };
    }
  };
}
module.exports = { createStore, ApiError, GST_RATE };
