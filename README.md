# Expense Tracker

Expense Tracker is a full-stack application with a FastAPI backend, a Next.js
frontend, and PostgreSQL for persistence.

## Repository structure

- `backend/` - FastAPI application, domain modules, and Alembic migrations
- `frontend/` - Next.js application
- `compose.yaml` - development stack: PostgreSQL, backend and frontend with hot reload
- `compose.prod.yaml` - production stack (see [Production](#production))
- `scripts/` - security scan and API types check, also run by CI
- `.github/workflows/ci.yml` - CI: tests, linters, type checks, build, security scan

## Prerequisites

- Docker and Docker Compose
- Node.js 20+ and npm (for running the frontend outside Docker)
- Python 3.13+ and [uv](https://docs.astral.sh/uv/) (for running the backend outside Docker)

## Run with Docker Compose

From the repository root, create a `.env` file and set `SECRET_KEY` in it
(Compose refuses to start without it):

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_hex(32))"
```

Paste the generated value after `SECRET_KEY=` in `.env`. To try two-factor
authentication locally, also set `TOTP_ENCRYPTION_KEY` (optional in
development):

```bash
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Then start the database and the backend:

```bash
docker compose up --build
```

and, in another terminal, the frontend on the host, so that every change shows
up immediately without rebuilding an image:

```bash
cd frontend
cp .env.local.example .env.local   # first time only
npm install                        # first time, or when dependencies change
npm run dev
```

To run the frontend in a container too, use the `full` profile instead of
`npm run dev` (both use port 3000):

```bash
docker compose --profile full up --build
```

The services are available at:

- Frontend: <http://localhost:3000>
- Backend API: <http://localhost:8000>
- API documentation: <http://localhost:8000/docs>

The backend runs database migrations automatically when it starts.

Both containers run as unprivileged users (`app` for the backend, `node` for
the frontend). If a container fails because it cannot write to an old anonymous
volume, owned by root, recreate the volumes once:

```bash
docker compose --profile full up --build --renew-anon-volumes
```

To stop the services (without `--profile full`, a running frontend container is
left up):

```bash
docker compose --profile full down
```

## Run services locally

Start PostgreSQL separately, then copy the environment examples:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.local.example frontend/.env.local
```

Set `SECRET_KEY` in `backend/.env` to a newly generated value
(`python3 -c "import secrets; print(secrets.token_hex(32))"`): the backend does
not start without it.

Install backend dependencies and run migrations:

```bash
cd backend
uv sync
uv run alembic upgrade head
uv run fastapi dev src/main.py
```

In another terminal, install and start the frontend:

```bash
cd frontend
npm install
npm run dev
```

## Useful commands

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

Backend:

```bash
cd backend
uv run pytest
uv run ruff check      # lint (add --fix to apply safe fixes)
uv run mypy            # type check
uv run alembic upgrade head
```

From the repository root:

```bash
./scripts/check-api-types.sh   # fails if frontend/types/generated.ts is stale
./scripts/security-scan.sh     # see Security tools
```

CI (`.github/workflows/ci.yml`) runs all of the above on every push to `main`
and on pull requests.

### Backend tests

`uv run pytest` runs unit tests and integration tests. Integration tests
(`backend/tests/integration/`) call the API against a real PostgreSQL database:
by default they start a throwaway `postgres:16-alpine` container with
[testcontainers](https://testcontainers.com/), so Docker must be running. To
use an existing database instead (e.g. in CI), set `TEST_DATABASE_URL`:

```bash
TEST_DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/test_db uv run pytest
```

Alembic migrations are applied once per run and every test runs inside a
transaction that is rolled back, so tests never leave data behind. Without
Docker or `TEST_DATABASE_URL` the integration tests are skipped.

## Security tools

All security checks run with one command from the repository root:

```bash
./scripts/security-scan.sh
```

It prints a PASS/FAIL summary and exits with a non-zero status if any check
reports a problem. CI runs it on every push and pull request, with pinned
versions of semgrep, gitleaks and trivy. Locally, `semgrep`, `gitleaks` and
`trivy` are installed separately, and Docker must be running (the production
images are built and scanned):

```bash
brew install semgrep gitleaks trivy
```

| Tool | Type | Scope | Installed as | Configuration |
|---|---|---|---|---|
| [bandit](https://bandit.readthedocs.io/) | SAST | Python code in `backend/src` | backend dev dependency | `[tool.bandit]` in `backend/pyproject.toml` |
| [pip-audit](https://github.com/pypa/pip-audit) | Dependency audit | Python dependencies (`uv.lock`) | backend dev dependency | none |
| [eslint-plugin-security](https://github.com/eslint-community/eslint-plugin-security) | SAST | TypeScript/React code, part of `npm run lint` | frontend dev dependency | `frontend/eslint.config.mjs` |
| [npm audit](https://docs.npmjs.com/cli/commands/npm-audit) | Dependency audit | npm dependencies (`package-lock.json`) | built into npm | none |
| [Semgrep](https://semgrep.dev/) | SAST | whole repo: Python, TypeScript, React, Next.js, OWASP Top 10, Dockerfiles | Homebrew | rule packs listed in `scripts/security-scan.sh` |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Secret scanning | git history and uncommitted changes | Homebrew | `.gitleaksignore` |
| [Trivy](https://trivy.dev/) | Image and configuration scanning | the production images (system packages, installed packages, secrets) and the Dockerfiles | Homebrew | `.trivyignore.yaml` |
| [Ruff](https://docs.astral.sh/ruff/) `S` rules | SAST (flake8-bandit) | Python code, part of `uv run ruff check` | backend dev dependency | `[tool.ruff]` in `backend/pyproject.toml` |

Semgrep runs with `--metrics=off`: it downloads the rule packs from the
Semgrep registry but does not send the code or usage metrics. Trivy runs with
telemetry off; it downloads its vulnerability database at each scan.

The images are kept small so that the scan has little to report: both are
Alpine-based with `apk upgrade` at build time, the backend image has no pip
and its production target no uv, and the frontend production image has no npm
(the server starts with `node node_modules/next/dist/bin/next start`). In
CI, Trivy is the binary of an immutable GitHub release with its checksum
verified, not `aquasecurity/trivy-action`, whose tags were replaced with
malicious code in March 2026.

[Dependabot](.github/dependabot.yml) opens weekly pull requests for the uv
and npm dependencies, the GitHub Actions and the Docker images, and waits
7 days after a release before proposing it. Python, Node.js and PostgreSQL
are not moved to a new minor or major version by Dependabot: their image
tags follow the patch releases, so a rebuild picks up the fixes.

### Handling findings

- Fix real problems in the code or by upgrading the dependency.
- Suppress confirmed false positives where they occur, always with a comment
  explaining why: `# nosec <ID>` (bandit), `eslint-disable-next-line <rule>`
  (ESLint), `# nosemgrep: <rule-id>` (Semgrep), a fingerprint in
  `.gitleaksignore` (gitleaks), an entry with `statement` and `expired_at`
  in `.trivyignore.yaml` (Trivy).
- A secret found by gitleaks must be rotated before it is added to
  `.gitleaksignore`: removing it from the code does not remove it from the git
  history.

## Authentication

The session lives in two HttpOnly cookies set by the backend, so scripts in the
page can never read the tokens:

- `et_access`: short-lived access token, sent to every API route.
- `et_refresh`: refresh token, sent only to `/api/v1/auth/*`. It is rotated at
  every `/auth/refresh`; reusing an already rotated token revokes the whole
  session. `/auth/logout` revokes it server-side and clears both cookies.
  Stored tokens are deleted a day after they expire, by a job that runs at
  startup and daily (`REFRESH_TOKEN_CLEANUP_ENABLED`).
- Every request checks that the access token's session is still open: after a
  logout, the reuse of a rotated refresh token, a 2FA change or a password
  change, the session's access tokens are refused at once
  (`401 Session has ended`), without waiting for them to expire.

Other protections:

- CSRF: every POST, PUT, PATCH and DELETE that carries the session cookies
  must have an `Origin` header listed in `BACKEND_CORS_ORIGINS` and an
  `X-CSRF-Token` header with the session's token (on top of `SameSite=Lax`).
  The token is an HMAC of the session id, returned in the `X-CSRF-Token`
  response header of login and refresh and by `GET /api/v1/auth/csrf`; the
  frontend keeps it in memory only. Clients that authenticate with an
  `Authorization: Bearer` header and send no cookies are not checked.
- Login is limited per IP and per email (failed attempts), registration per IP;
  over the limit the API answers `429` with `Retry-After`. Counters are kept in
  memory, per process: a restart clears them.
- Blocks on an account grow. After 5 failed logins an email is blocked for 15
  minutes; from then on each new failure doubles the wait, up to 1 hour
  (`LOGIN_MAX_BLOCK_SECONDS`). Wrong 2FA codes work the same way, up to 4 hours
  (`TWO_FACTOR_MAX_BLOCK_SECONDS`): a year of guessing codes with a stolen
  password has less than a 1% chance. A success, or 24 hours without failures
  (`FAILURE_MEMORY_SECONDS`), starts over.
- `COOKIE_SECURE` must stay `true` wherever the API is served over HTTPS; the
  development setup sets it to `false` because it runs on plain HTTP.
- Content Security Policy: `frontend/proxy.ts` sets it on every page with a
  fresh nonce (`frontend/lib/csp.ts`). Only the scripts and styles rendered by
  Next.js run; injected inline scripts and event handlers, and requests to
  other origins than the app and the API, are blocked. Pages are therefore
  rendered per request (`dynamic = "force-dynamic"`, no `cacheComponents`).
  `app/(dashboard)/loading.tsx` keeps navigation instant: without it Next.js
  would not prefetch dynamic pages.
  Set `CSP_REPORT_ONLY=true` on the frontend to only report violations in the
  browser console while checking a change. `next.config.ts` adds `nosniff`,
  `Referrer-Policy` and `Permissions-Policy`; the API sends
  `default-src 'none'` and `nosniff` on its JSON responses (except `/docs`).
- Security events are logged as one JSON line each on the `src.security`
  logger (`backend/src/core/security_log.py`): logins (failed, with the
  reason, and successful), registrations, logouts, `429` responses, reused
  refresh tokens, CSRF rejections, password changes and resets, deleted
  accounts, 2FA codes (failed, or
  accepted with the factor used), enabling or disabling 2FA and new recovery
  codes. Each line has the user id when known and the client IP. Passwords,
  codes and tokens are never logged: only an allowlist of fields is accepted,
  and emails of unknown accounts appear as a keyed hash (`email_hash`). Lines
  at `WARNING` are the ones to watch: failures, a reused rotated token (likely
  theft), a recovery code used, a password changed or reset, an account
  deleted, 2FA disabled. In
  development `DEBUG=true` also turns on SQLAlchemy's query log, which hides
  the query parameters.

### Passwords

Passwords are hashed with Argon2id and are 8 to 128 characters long. At
registration and password change, a password is also refused when it is one
of the passwords most found in breaches, without regard to case
(`backend/src/core/data/common_passwords.txt`: the entries of 8 characters or
more of the UK NCSC list of 100,000, from SecLists, MIT License), or when it
is the email address. The check is local: nothing about the password leaves
the server.

`POST /api/v1/auth/password` (Settings > Password) changes the password. It
needs the current password and, with 2FA enabled, a code; wrong attempts are
limited per user, separately from the codes at login, so whoever stole only
the password cannot stop the owner from changing it. Every other session
of the user is logged out, the current one stays open.

There is no password reset by email: the app sends no email. Whoever runs the
server can set a new password for a user, typed twice and never shown. It logs
out every session of the user and leaves 2FA as it is:

```bash
docker compose -f compose.prod.yaml --env-file .env.prod exec backend \
  python -m src.modules.auth.reset_password user@example.com
```

In development, from `backend/`: `uv run python -m
src.modules.auth.reset_password user@example.com`.

### Account deletion

`POST /api/v1/auth/delete-account` (Settings > Delete account) deletes the user
and all their data at once, and cannot be undone. It needs the password and,
with 2FA enabled, a code. Copies in database backups last as long as the
backups. The security log keeps the id of the deleted user, not their data.

### Two-factor authentication

Users can enable TOTP codes (RFC 6238, any authenticator app) from Settings:

1. `POST /auth/2fa/setup` (password required) returns a new secret as a QR
   code and as text; `POST /auth/2fa/enable` with a first code activates it
   and returns 10 one-time recovery codes, shown only then.
2. With 2FA enabled, `POST /auth/login` answers `202` and sets only `et_2fa`,
   a 5-minute HttpOnly ticket scoped to `/api/v1/auth/login`. The session
   cookies are set by `POST /auth/login/2fa` once it receives a valid app or
   recovery code.
3. `POST /auth/2fa/disable` and `POST /auth/2fa/recovery-codes` need the
   password and a current code. Enabling or disabling 2FA logs out the
   user's other sessions at once.

Secrets are encrypted with `TOTP_ENCRYPTION_KEY` (Fernet), separate from
`SECRET_KEY`; recovery codes are stored as Argon2 hashes. Each app code is
accepted once, and wrong passwords or codes are limited per user: after
`TWO_FACTOR_MAX_FAILURES` the first block lasts
`TWO_FACTOR_RATE_LIMIT_WINDOW_SECONDS`, the next ones longer.
`TOTP_ENCRYPTION_KEY` is required in production: back it up, because losing or
changing it locks out every user with 2FA enabled.

Deployment note: the frontend and the API must be on the same site (for example
`app.example.com` and `api.example.com`), otherwise browsers do not send
`SameSite=Lax` cookies with API requests.

## API contract types

The backend's FastAPI OpenAPI schema is the source of truth for frontend API
types. Regenerate the TypeScript contract types when backend routes or Pydantic
schemas change; no running server is needed:

```bash
./scripts/check-api-types.sh --write
```

(`npm run generate:api` in `frontend/` does the same from a running backend.)
CI fails when the committed file is out of date.

This updates `frontend/types/generated.ts`. The domain types in
`frontend/types/` are aliases over the generated schemas, so API shape changes
surface as frontend type-checking errors.

## Money, periods and recurring transactions

- **Currencies.** Every account has its own currency; totals, budgets and
  charts are converted into the user's base currency. Rates come from the ECB
  euro reference rates, downloaded at startup and every 6 hours
  (`EXCHANGE_RATES_ECB_ENABLED`; the first time the whole history since 1999,
  about 60 MB in the database), and from manual rates entered in *Settings*,
  which take precedence from their date on. Income and expenses use the rate of
  their day, balances today's rate. A currency without any rate is left out of
  the totals and listed in `unconverted_currencies`. Budgets and savings goals
  are amounts in the base currency: changing it converts them at today's rate,
  and is refused if there are some and the rate is unknown.
- **Transfers across currencies** carry an `exchange_rate`: the destination
  account receives `amount × exchange_rate`. The form suggests the rate of the
  day of the transfer (`GET /exchange-rates/pair`), or none if it is unknown.
  Between accounts in the same currency, and for income and expenses, the rate
  must be 1.
- **Periods** (current month, budget month or year, monthly trend) start at
  midnight in the user's time zone, set in *Settings*.
- **Planned transactions**, dated after today, do not count yet in balances,
  totals and budgets: until their day the dashboard and the transactions show
  them as upcoming.
- **Subcategories** count towards their parent category in budgets, in the
  category breakdown and when filtering transactions.
- **Recurring transactions** with `auto_create` are created by a background job
  every hour (`RECURRING_TRANSACTIONS_ENABLED`), catching up missed
  occurrences; the others wait in *Recurring* for the user to confirm or skip
  them. The amount and the day can be corrected while confirming, for that
  occurrence only. Both requests carry the `due_date` of the occurrence, so repeating one
  gives a 409 instead of handling the next occurrence. Monthly items keep their
  day (31 January, 28 February, 31 March). Edits apply from the next occurrence
  on; a new next date or frequency restarts the count from that date.

## Languages

The interface is in Italian, English and Spanish.

- **Which one.** Each user has a `language`, changed from the sidebar and
  stored with the account. The `et_locale` cookie keeps it for the
  pages before the login, where a selector changes it; without the cookie the
  browser's `Accept-Language` decides, and English is used if it asks for none
  of the three.
- **Texts** are in `frontend/lib/i18n/messages/`, one file per language, and
  components read them with `useI18n()`, which also formats amounts and dates.
  `it.ts` defines the type of the others, so a missing text is a type-checking
  error.
- **Errors.** The API answers in English and the frontend translates the known
  messages by their exact text (`apiErrors`): change both together. The errors
  in an Excel file are the exception: the backend writes them in the user's
  language.
- **To add a language,** extend `Language` in `backend/src/core/languages.py`
  and `FILE_TEXTS` in `transaction_files/texts.py`, and regenerate the API
  types. In the frontend add it to `lib/i18n/config.ts`, write its file of
  texts and return it in `lib/i18n/messages/index.ts`: without this last step,
  Italian is used.

## Theme

The interface follows the light or dark theme of the device; *Settings* can fix
one of the two for the browser in use, saved in the `et_theme` cookie so that the
server renders the right colors from the start. Each color role in
`frontend/app/globals.css` has both values. Animations are switched off when the
system asks for reduced motion.

## Excel import and export

The page of an account exports its transactions to an `.xlsx` file and imports
them from one with the same columns (`backend/src/modules/transaction_files/`).
Only `Date`, `Type` and `Amount` are required; the page also offers an empty
template with drop-down lists. The names of columns and types are in the
user's language, and a file in any of the three can be imported. Italian files
exported when expenses were called `Uscita` instead of `Spesa` are still read.

- **Nothing is recorded before the confirmation.** The preview shows the rows
  with errors, which are left out, and the probable duplicates (same day, type,
  accounts, amount and payee as a recorded transaction), which the user can
  include one by one. The import records all the chosen rows or none.
- **Amounts** are always positive and in the currency of the source account;
  `Type` decides the sign. `Transfer received` is a transfer whose source
  is `Other account`. `Exchange rate` is needed only between different currencies.
- **Categories** are matched by name, subcategories also as `Parent > Name`. An
  unknown one is not created: the transaction is imported without a category.
- **Dates** are in the user's time zone; without a time they become noon.
- Tags, receipts and the cleared flag are not in the file.
- **Limits:** 2 MB and 5,000 rows per file. Files are not stored; their XML is
  parsed with defusedxml, and texts are never written as formulas.

## Production

`compose.prod.yaml` builds the `prod` targets of the Dockerfiles: no dev
dependencies, no bind mounts, `fastapi run` and `next start`, non-root users,
ports published on 127.0.0.1 only.

```bash
cp .env.prod.example .env.prod   # fill in the values, never commit it
docker compose -f compose.prod.yaml --env-file .env.prod up -d --build
```

Put a reverse proxy that terminates HTTPS in front of it, with the frontend
and the API on the same site (e.g. `app.example.com` and `api.example.com`):
session cookies are `Secure` and `SameSite=Lax`. Set `FORWARDED_ALLOW_IPS` to
the proxy's address so the login rate limits see the real client IP.
`NEXT_PUBLIC_API_URL` is inlined into the frontend at build time: rebuild the
frontend image when it changes.

## Configuration

Use the example environment files as a starting point. Do not commit local
`.env` files or production credentials. `SECRET_KEY` is required and has no
default: generate a unique value for every environment. The key that was
previously committed to this repository is rejected at startup.
`TOTP_ENCRYPTION_KEY` is required in production (see Two-factor
authentication). Configuration errors never print the values received.
