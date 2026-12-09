# Bharat Agrolink – Mini Agriculture Marketplace

Product listing + cart + seller-wise order summary with 18% GST.
**SQLite database** (Node ka built-in `node:sqlite`) – products aur carts DB mein store hote hain. **Node.js 22.13+ chahiye**, koi npm install nahi.

## Run
```bash
npm start        # http://localhost:3000
npm test         # logic tests
```

## Structure
```
server.js          HTTP server + REST API (plain Node http)
lib/db.js          SQLite schema + auto-seed (pehli run par)
lib/cart.js        Cart + order calculation logic (SQL queries)
data/products.json Seed data (sample products)
data/marketplace.db Auto-created SQLite file (gitignored)
public/index.html  UI (vanilla JS)
test/cart.test.js  Tests incl. the assignment's expected output
screenshots/       UI screenshots
```

## API
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/products?category=Seeds` | Product list (name, image, price, stock, `inStock`) |
| GET | `/api/categories` | Category list |
| GET | `/api/cart` | Cart grouped by seller + totals |
| POST | `/api/cart/items` `{productId, quantity?}` | Add to cart |
| PATCH | `/api/cart/items/:id` `{quantity}` | Set quantity (0 = remove) |
| DELETE | `/api/cart/items/:id` | Remove item |
| POST | `/api/orders` | **Place order** from cart (stock check + decrement + save order + clear cart, one transaction) |
| GET | `/api/orders/:id` | Order details |

Cart `X-Cart-Id` header se identify hota hai (browser localStorage mein random id). Cart `cart_items` table mein save hota hai, isliye server restart par bhi bacha rehta hai.
Errors: `409` (stock se zyada / out of stock), `404`, `400`.

## Database schema
```
sellers(id, name UNIQUE)
products(id, name, seller_id -> sellers, category, price, stock >= 0, image)
cart_items(cart_id, product_id -> products, qty > 0, PRIMARY KEY(cart_id, product_id))
orders(id, cart_id, subtotal, gst, total, created_at)
order_items(id, order_id -> orders, product_id, name, seller, price, qty, line_total)
```
DB reset karna ho to `data/marketplace.db` delete kar do; agle start par seed dobara ho jayega.

## Logic (short)
0. **Place Order:** ek DB transaction mein stock dobara check hota hai, `stock = stock - qty` hota hai (`WHERE stock >= qty` se oversell nahi hota), order + items save hote hain aur cart clear hota hai. Koi step fail ho to poora rollback.
1. **Stock validation (server-side):** add/update par `newQty > stock` ya `stock == 0` ho to 409 error. UI mein button disabled hota hai, lekin asli check backend par hai.
2. **Grouping:** cart items `seller` ke basis par group hote hain; har seller ka alag subtotal.
3. **Calculation:** `lineTotal = price × qty` → seller `subtotal` → `GST = round(subtotal × 18 / 100)` → `total = subtotal + GST`. Grand totals sellers ke sum hain.
4. **Example:** Wheat ×2 (1000) + Urea ×1 (300) = ₹1,300; GST ₹234; Total ₹1,534 ✅

## Assumptions / Production notes
- GST flat 18%, prices tax-exclusive (assignment ke mutabiq). Production mein product-wise HSN/GST slab aur inclusive/exclusive pricing chahiye.
- Production mein money paise (integer) mein, Postgres, auth-based cart, aur order place karte waqt atomic stock decrement (transaction) hona chahiye.
