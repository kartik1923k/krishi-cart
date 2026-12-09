const http = require('http'), fs = require('fs'), path = require('path');
const { createStore, ApiError } = require('./lib/cart');
const { openDb } = require('./lib/db');

const store = createStore(openDb());
const PORT = process.env.PORT || 3000;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const readBody = req => new Promise(resolve => {
  let d = ''; req.on('data', c => d += c);
  req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
});

async function api(req, res, url) {
  const cartId = req.headers['x-cart-id'] || 'default';
  const route = url.pathname.split('/').filter(Boolean).slice(1); // after 'api'

  // GET /api/products?category=Seeds
  if (req.method === 'GET' && route[0] === 'products') {
    return send(res, 200, store.listProducts(url.searchParams.get('category')));
  }
  if (req.method === 'GET' && route[0] === 'categories')
    return send(res, 200, store.listCategories());

  // GET /api/cart  -> items grouped by seller + totals
  if (req.method === 'GET' && route[0] === 'cart' && !route[1]) return send(res, 200, store.calculateOrder(cartId));

  // POST /api/cart/items {productId, quantity?}
  if (req.method === 'POST' && route[0] === 'cart' && route[1] === 'items') {
    const b = await readBody(req);
    store.addItem(cartId, b.productId, b.quantity ?? 1);
    return send(res, 200, store.calculateOrder(cartId));
  }
  // PATCH /api/cart/items/:id {quantity}   DELETE /api/cart/items/:id
  if (route[0] === 'cart' && route[1] === 'items' && route[2]) {
    if (req.method === 'PATCH') { const b = await readBody(req); store.setQty(cartId, route[2], b.quantity); }
    else if (req.method === 'DELETE') store.removeItem(cartId, route[2]);
    else throw new ApiError(405, 'Method not allowed');
    return send(res, 200, store.calculateOrder(cartId));
  }
  // POST /api/orders  -> place order from current cart;  GET /api/orders/:id
  if (route[0] === 'orders') {
    if (req.method === 'POST' && !route[1]) return send(res, 201, store.placeOrder(cartId));
    if (req.method === 'GET' && route[1]) return send(res, 200, store.getOrder(cartId, route[1]));
  }
  throw new ApiError(404, 'Route not found');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`Bharat Agrolink running at http://localhost:${PORT}`));
module.exports = server;
