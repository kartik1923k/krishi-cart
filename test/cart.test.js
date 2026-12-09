const assert = require('assert');
const { openDb } = require('../lib/db');
const { createStore } = require('../lib/cart');
const s = createStore(openDb(':memory:')); // fresh seeded in-memory DB

// Expected output from assignment: Wheat x2 + Urea x1
s.addItem('t1', 1, 2); s.addItem('t1', 2, 1);
const o = s.calculateOrder('t1');
assert.strictEqual(o.subtotal, 1300); assert.strictEqual(o.gst, 234); assert.strictEqual(o.total, 1534);
assert.deepStrictEqual(o.sellers.map(x => x.seller), ['Seller A', 'Seller B']);

// Stock limits
assert.throws(() => s.addItem('t1', 2, 5), /Only 5/);
assert.throws(() => s.addItem('t2', 3, 1), /out of stock/);
assert.throws(() => s.setQty('t1', 1, 11), /Only 10/);

// Decrease / remove
s.setQty('t1', 1, 1); assert.strictEqual(s.calculateOrder('t1').subtotal, 800);
s.setQty('t1', 1, 0); assert.strictEqual(s.calculateOrder('t1').sellers.length, 1);

// Category filter + carts are isolated per cartId
assert.deepStrictEqual(s.listProducts('Seeds').map(p => p.name), ['Wheat Seeds', 'Mustard Seeds']);
assert.strictEqual(s.calculateOrder('other').total, 0);
// Place order: stock decremented, cart cleared, totals saved
const t3 = 'buyer';
s.addItem(t3, 1, 2); s.addItem(t3, 2, 1);
const ord = s.placeOrder(t3);
assert.strictEqual(ord.total, 1534); assert.strictEqual(ord.sellers.length, 2);
assert.strictEqual(s.calculateOrder(t3).itemCount, 0);                       // cart cleared
assert.strictEqual(s.listProducts().find(p => p.id === 1).stock, 8);          // 10 - 2
assert.strictEqual(s.listProducts().find(p => p.id === 2).stock, 4);          // 5 - 1
assert.throws(() => s.addItem(t3, 2, 5), /Only 4/);                           // new stock respected
assert.throws(() => s.placeOrder(t3), /Cart is empty/);
assert.strictEqual(s.getOrder(t3, ord.orderId).total, 1534);
assert.throws(() => s.getOrder('someone-else', ord.orderId), /not found/);
// Stock changed after item was added to cart -> checkout must fail and roll back
s.addItem('c1', 2, 4); s.addItem('c2', 2, 4); s.placeOrder('c1');
assert.throws(() => s.placeOrder('c2'), /Only 0|out of stock/);
assert.strictEqual(s.listProducts().find(p => p.id === 2).stock, 0);
console.log('All tests passed ✅');
