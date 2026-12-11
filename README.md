# Pockiva

Privacy-first envelope budgeting for Kenya.

## Frontend-only development

The landing page and browser-only demo do not need Docker or the API:

```bash
cd apps/web
npm install
npm run dev
```

The landing page's optional 90-second video uses `VITE_EXPLAINER_VIDEO_URL` in `apps/web/.env.local`. Set it to a hosted video URL or a file under `apps/web/public`; if unset, the player shows a ready-to-connect message. This `VITE_` value is public and must not contain secrets.

Sign-in and sign-up do require the API and its database. If those services are stopped, the Vite proxy cannot reach `localhost:8000` and OTP requests will fail. You do not need the worker or scheduler just to test OTP.

## Full local API

```bash
docker compose -f infra/docker-compose.yml up -d --build db redis api
docker compose -f infra/docker-compose.yml run --rm --no-deps api alembic upgrade head
cd apps/web && npm install && npm run dev
```

Start Docker Desktop before running Compose. Vite serves the web app at `http://localhost:5173` and proxies `/api` requests to the API at `http://localhost:8000`. Compose uses PostgreSQL, which is separate from the host's local SQLite database. Back up any existing database before migrating it. Rebuild the API image after changing Python dependencies; otherwise its installed packages may be out of date. Start the `db`, `redis`, and `api` services when you need authentication or API-backed screens; stop them when you return to frontend-only work. If you run the API directly on the host instead, copy `apps/api/.env.example` to `apps/api/.env`, install `apps/api` with its dev extras, run `alembic upgrade head`, then run Uvicorn from the `apps/api` directory.

The Vite proxy is development-only. A deployment must route `/api` to the API service (or configure an API base URL), set `APP_ENV` to a non-local value, and provide working SMTP and Africa's Talking credentials for email and SMS OTP. Never expose the local development OTP code in a deployed environment.

For managed PostgreSQL staging, supply `DATABASE_URL` securely using the
`postgresql+asyncpg` driver and `?ssl=verify-full`; set `PGSSLROOTCERT` to a
trusted CA bundle available to the API, migration process, and worker. The
worker translates this SSL option to psycopg2's `sslmode`. Provider-generated
URLs may contain options unsupported by asyncpg; verify them rather than
pasting a libpq URL unchanged. Never commit or share the connection string.
Use a separate disposable database for tests and set `TEST_DATABASE_URL` to
it: the API test fixture creates and drops tables there. The fixture rejects
an identical PostgreSQL host and database, but cannot detect aliases that
refer to the same database.

## Structure

```
pockiva/
  apps/api/          FastAPI service (Python 3.12)
  apps/web/          Customer PWA (TypeScript + React)
  apps/admin/        Admin console
  packages/design-tokens/  Shared colours, spacing, icons
  docs/              ADRs, OpenAPI export, runbooks
  infra/             Docker Compose, deployment
```

## Parts built so far

- **Part 1** — Foundations: ledger core, DB schema, migrations, acceptance tests, docker compose
- **Part 2** — API layer: auth, envelopes, ledger endpoints, savings, loans, summary
- **Part 3** — PWA: React app, all screens, offline support, client-side encryption
- **Part 4** — Notifications, subscriptions, admin console

## Admin console

The admin console is available at `http://localhost:5173/admin`. Admin sign-in is invite-only and email OTP based; it does not offer admin self-registration. `SUPER_ADMIN_EMAIL` identifies the initial super-admin (defaults to `gladyswahito7@gmail.com`). Set it in `apps/api/.env` before the first admin sign-in if you need a different owner. Apply database changes with `alembic upgrade head`.

The super-admin can invite admins and assign one of these least-privilege roles:

- **Support** — view user summaries, suspend/reactivate accounts with a recorded reason, and read the audit log.
- **Finance** — view aggregate subscription metrics and grant a complimentary month.
- **Compliance** — view aggregate metrics and the read-only audit log.
- **Super-admin** — manage the admin team and access all current admin functions.

Admins request an OTP only after the super-admin has invited their email. In local development, the API returns a development code in the sign-in page; production requires working email delivery settings. Admin actions are recorded in the audit log. The console never exposes encrypted envelope names, notes, or balances.

## Ledger invariant

`Bank balance = Wallet + Σ envelopes + Savings`

All money is stored as integer cents. No floats.
