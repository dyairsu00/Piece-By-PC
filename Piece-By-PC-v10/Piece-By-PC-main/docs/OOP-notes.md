# OOP concepts actually used in Piece by PC (v9)

All classes live in `js/models.js`, `js/categories.js`, `js/dialog.js`.
Diagram: `docs/class-diagram.png` (source: `docs/classes.mmd`).

## 1. Classes and objects
| Class | File | Object created where |
|---|---|---|
| `Product` | models.js | `Product.fromRows(data)` in userMenu.js / home.js |
| `Cart`, `CartItem` | models.js | `Cart.load()` at the top of userMenu.js and home.js |
| `Order`, `OrderItem` | models.js | `Order.place(...)` at checkout, `Order.historyFor(...)` for order history |
| `User`, `Customer`, `Admin` | models.js | `User.current(client)` on login, home, shop and admin pages |
| `StockMovement` | models.js | `StockMovement.recent(...)` fills the Stock History page; `StockMovement.record(...)` is called by the STOCK form in admin.js |
| `Dialog` | dialog.js | `window.pieceDialog = new Dialog()` |
| `Categories` | categories.js | static only (never instantiated) |

## 2. Encapsulation (JavaScript `#private` fields)
- `Product.#stock` is read through the getter `stock`; `product.stock = 99` does nothing.
- `Cart.#items` can't be pushed into from outside; the `items` getter returns a copy. Changes go through `add()`, `increase()`, `decrease()`, `removeAt()`, `clear()`, which also save to localStorage.
- `User.#id` and `User.#role` are read-only through getters.
- `Dialog.#open()` is a private method; only `confirm()` and `alert()` are public.
- Limit: this protects code from mistakes, not from a malicious user (anyone can edit JS in the browser). The real protection is Supabase RLS and `place_order()`.

## 3. Inheritance
- `Customer extends User` and `Admin extends User`.
- `User.create(fields)` returns an `Admin` or a `Customer` depending on `profiles.role`.
- Honest note: the hierarchy is small. `Customer` adds nothing of its own; `Admin` overrides three members.

## 4. Polymorphism (method overriding)
`homePage`, `canManageProducts` and `describe()` are defined in `User` and overridden in `Admin`. Callers don't check the role:
- login.js and home.js: `window.location.replace(user.homePage)`
- admin.js: `if (!user.canManageProducts) redirect`
- userMenu.js: `if (user.canManageProducts) showAdminLink()`

## 5. Abstraction
`Order.place(client, cart, address)` hides the `place_order` RPC call from the page. `StockMovement.record(...)` hides the `record_stock_movement` RPC call (and `StockMovement.label` hides the code-to-text mapping) from admin.js. `cart.reconcile(liveRows)` hides the "remove unavailable items, lower quantities, refresh prices" rules.

## 6. Static members
`StockMovement.record()/recent()/fromRows()`, `Cart.load()`, `Order.place()`, `Order.historyFor()`, `User.current()`, `User.create()`, `Product.fromRows()`, `Categories.of()/list/renderChips()`.

## Not claimed
- No abstract classes or interfaces (JavaScript has none built in).
- admin.js still works with plain product rows and functions; it uses `User`/`Admin`, `Categories` and `StockMovement` only.
- `Categories` is a static namespace, not an object model.
- Page scripts (userMenu.js, home.js, admin.js) are still procedural; they call the classes.
