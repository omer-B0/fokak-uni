# FOKAK: an e-commerce and operations system for a dessert business

This repository contains a working commercial system rather than a course exercise. It runs the online shop and the back
office of FOKAK, a dessert business in Greater Cairo, Egypt. At the time this snapshot was taken it had taken 43 orders,
and it is in daily use by the business and its customers. The location features described below were not added
for their own sake: the business could not deliver reliably without them. A typed address in Greater Cairo is often not
enough for a driver to find the door, and a delivery area defined only by governorate names cannot tell an address the
business serves from one it does not.

## What the system is and does

The system is a single application split into three packages: a web client, an HTTP API, and a package of code shared
between them. It is a modular monolith. Each business area (catalogue, orders, payments, shipping, accounts, finance,
inventory, point of sale) is a module that owns its routes, its business logic and its database queries, and modules call
each other only through their service layer.

For customers it provides:

- A bilingual catalogue in English and Arabic, with the page direction switching between left-to-right and right-to-left.
- A box builder in which a customer fills a box of a chosen size with a mix of products. A box is priced as a fixed base
  price for its size plus an optional per-product surcharge.
- A cart kept in the browser, which stores only product identifiers and quantities. Prices are always computed by the
  server.
- Checkout without an account (name, phone number and address), paying by cash on delivery or by a manual bank-app
  transfer that staff verify. An optional account adds order history and saved addresses. Sign-in is by phone number and
  a one-time code; there are no passwords anywhere in the customer-facing system.
- An optional delivery pin: on a map, the customer marks where the order should go, inside the area the business serves
  for the chosen governorate.
- Order tracking through a private link issued when the order is placed. Order numbers are sequential and are never
  enough on their own to open an order.

For the business it provides an administration area covering the catalogue, orders and their status changes, payment
verification, delivery zones and their pin areas, settings and admin accounts, and an operations layer covering cash
collections, expenses, partner balances, supplier invoices, recipe costing, stock movements, staff accounts, reports,
and a point-of-sale screen for a market booth that keeps working offline and synchronises later.

Some design choices that recur throughout the code:

- Money is held as integer minor units (piastres) everywhere; it is formatted only for display.
- An order stores copies of the names and prices it was placed with, so later catalogue edits never change a past order.
- Every status change and payment decision is recorded in an audit trail with the acting staff member.
- Admin sessions are opaque tokens whose keyed hashes are stored server-side, so a session can be revoked immediately.
- Paths that decide from an order's state lock the order row first, so concurrent requests cannot both act on the same
  state.

## Stack

Runtime and tooling:

- Node.js 24, npm workspaces, TypeScript 5.9 (strict, ES modules)
- PostgreSQL 18

API (`apps/api`):

- Fastify 5.12 with `fastify-type-provider-zod` 4.0
- Zod 3.25 for request and response validation
- Drizzle ORM 0.45 with Drizzle Kit 0.31 for migrations, over the `postgres` driver 3.4
- argon2 0.41 (argon2id) for admin password hashing

Web client (`apps/web`):

- React 18.3 with React Router 7.18
- Vite 5.4
- Tailwind CSS 3.4, using logical properties for right-to-left layout
- Mapbox GL JS 3.36 for the delivery map

Testing and quality:

- Vitest 2.1, Testing Library (React 16.3) and jsdom 25
- ESLint 9

## Running it locally

You need Node.js 24 and a PostgreSQL 18 server. If you use Docker, this starts a database reachable only from your own
machine:

```bash
docker run -d --name fokak-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=fokak -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=fokak postgres:18
```

Then, from the repository root:

```bash
cp .env.example .env          # adjust DATABASE_URL if your database differs
npm ci
npm run build --workspace packages/shared
npm run db:migrate            # applies the migrations in apps/api/src/db/migrations
npm run db:seed               # catalogue, box sizes, delivery zones, and the first admin account from .env
npm run dev                   # API on http://localhost:3000, web on http://localhost:5173
```

The administration area is at http://localhost:5173/admin and accepts the `ADMIN_OWNER_EMAIL` and
`ADMIN_OWNER_PASSWORD` set in `.env`. The delivery map needs a Mapbox public token in `VITE_MAPBOX_TOKEN`. Without one
the map reports that it is unavailable, and everything else, checkout included, works.

The checks run in continuous integration are:

```bash
npm run typecheck
npm run lint
npm run test      # needs the database above, migrated and seeded
npm run build
```

## Where the location (GIS) parts live

The service area and the delivery pin are built from two primitives: a point (latitude and longitude, rounded to five
decimal places, about 1.1 metres) and an axis-aligned bounding box (west, south, east and north edges in degrees). No
geocoding is used anywhere. Nothing converts text to coordinates or coordinates to text, and the typed address remains
the required part of every order.

Service-area logic, shared by the browser and the server:

- `packages/shared/src/lib/location.ts` holds the rule. `pinAreaFor(governorate, zones)` returns the box a pin for that
  governorate must fall in, or nothing when no box is configured, in which case no pin is offered. `inPinArea` tests a
  point against a box, edges inclusive. `pinAreaSchema` constrains what an administrator may save: inside Egypt's
  bounds, west less than east, south less than north, and no side longer than two degrees. `PIN_LANDMARKS` and
  `checkPinArea` list known places in each governorate so the admin editor can show which of them a proposed box
  contains. Because the browser and the API run the same function, the map and the server cannot disagree about where a
  pin may go.
- `apps/api/src/modules/shipping/service.ts` (`pinAreaForGovernorate`) applies that rule on the server.
  `apps/api/src/modules/orders/service.ts` and `apps/api/src/modules/accounts/service.ts` call it before anything is
  written, and refuse a pin for a governorate with no box (`PIN_NOT_OFFERED`) or a pin outside the box
  (`PIN_OUTSIDE_AREA`).

Pin areas on shipping zones:

- `apps/api/src/db/schema/shipping.ts` declares `shipping_zones.pin_areas`, a JSON object mapping each governorate the
  zone delivers to onto its box.
- `apps/api/src/modules/shipping/repository.ts` (`setZonePinAreaById`) saves one governorate's box in a single SQL
  statement that rewrites only that key of the JSON object. Two administrators saving different governorates at the same
  moment therefore cannot overwrite each other's boxes.
- `apps/api/src/modules/shipping/routes.ts` exposes that save as `PATCH /admin/shipping-zones/:id/pin-area`, restricted
  to the owner role. The public `GET /shipping-zones` serves the boxes to the browser.

Pin constraints in the migrations (`apps/api/src/db/migrations/`):

- `0020_short_nemesis.sql` adds the pin columns: `customer_addresses.latitude` and `longitude`, and
  `orders.shipping_latitude` and `shipping_longitude`. They are stored as exact decimals (`numeric(7,5)` and
  `numeric(8,5)`) rather than floating point. Two check constraints per table require that a pin has both coordinates or
  neither, and that each coordinate is within its valid range. The order keeps its own copy of the pin, as it does of
  every other detail, so the courier sees the point the customer chose even if a saved address changes later.
- `0021_cool_vindicator.sql` adds the nullable `shipping_zones.pin_areas` column.
- `rollback/` holds the hand-written reversal of each of these migrations.

Map components (`apps/web/src/`):

- `components/map/provider.ts` defines a small interface through which the application draws maps.
  `components/map/mapboxProvider.ts` is the only file that imports Mapbox GL JS, and it loads the library only when a
  map is first shown. The tests substitute a fake provider and need no token, tiles or network.
- `components/map/LocationMap.tsx` is the interactive map for placing and dragging the pin, constrained to the
  governorate's box. `components/map/PinMiniMap.tsx` is the small preview shown in the checkout and address forms.
  `lib/maps.ts` reads the token, names the map style, and builds the plain link that opens an order's pin in Google
  Maps from the admin order page.
- `features/admin/PinAreasEditor.tsx` is the administrator's editor for the boxes. It validates as you type and lists
  the known places each box contains.

One limitation is worth stating. Boxes are rectangles, and neighbouring governorates overlap. Giza and Cairo face each
other across the Nile, and parts of each lie on both sides of any north-south line. A pin is therefore checked against
the box of the governorate the customer chose, not against the governorate's legal boundary. Polygons would remove the
overlap at the cost of a more complex editor and validation.

## About this repository

This is a prepared public snapshot of the system's source code, taken from the working repository at a single point in
time and published without its history. It contains the applications, the shared package, the database migrations and
the build and test configuration. The working repository is private because it also holds the business's production
configuration and operational records.
