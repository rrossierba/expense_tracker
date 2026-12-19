# Expense Tracker

Expense Tracker is a full-stack application with a FastAPI backend, a Next.js
frontend, and PostgreSQL for persistence.

## Repository structure

- `backend/` - FastAPI application, domain modules, and Alembic migrations
- `frontend/` - Next.js application
- `docs/` - requirements and engineering documentation
- `compose.yaml` - local PostgreSQL, backend, and frontend services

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

Paste the generated value after `SECRET_KEY=` in `.env`, then start the services:

```bash
docker compose up --build
```

The services are available at:

- Frontend: <http://localhost:3000>
- Backend API: <http://localhost:8000>
- API documentation: <http://localhost:8000/docs>

The backend runs database migrations automatically when it starts.

Both containers run as unprivileged users (`app` for the backend, `node` for
the frontend). If containers created before this change are still around,
recreate their anonymous volumes once so they are not owned by root:

```bash
docker compose up --build --renew-anon-volumes
```

To stop the services:

```bash
docker compose down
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
uv run alembic upgrade head
```

## Security tools

All security checks run with one command from the repository root:

```bash
./scripts/security-scan.sh
```

It prints a PASS/FAIL summary and exits with a non-zero status if any check
reports a problem. `semgrep` and `gitleaks` are installed separately:

```bash
brew install semgrep gitleaks
```

| Tool | Type | Scope | Installed as | Configuration |
|---|---|---|---|---|
| [bandit](https://bandit.readthedocs.io/) | SAST | Python code in `backend/src` | backend dev dependency | `[tool.bandit]` in `backend/pyproject.toml` |
| [pip-audit](https://github.com/pypa/pip-audit) | Dependency audit | Python dependencies (`uv.lock`) | backend dev dependency | none |
| [eslint-plugin-security](https://github.com/eslint-community/eslint-plugin-security) | SAST | TypeScript/React code, part of `npm run lint` | frontend dev dependency | `frontend/eslint.config.mjs` |
| [npm audit](https://docs.npmjs.com/cli/commands/npm-audit) | Dependency audit | npm dependencies (`package-lock.json`) | built into npm | none |
| [Semgrep](https://semgrep.dev/) | SAST | whole repo: Python, TypeScript, React, Next.js, OWASP Top 10, Dockerfiles | Homebrew | rule packs listed in `scripts/security-scan.sh` |
| [gitleaks](https://github.com/gitleaks/gitleaks) | Secret scanning | git history and uncommitted changes | Homebrew | `.gitleaksignore` |

Semgrep runs with `--metrics=off`: it downloads the rule packs from the
Semgrep registry but does not send the code or usage metrics.

### Handling findings

- Fix real problems in the code or by upgrading the dependency.
- Suppress confirmed false positives where they occur, always with a comment
  explaining why: `# nosec <ID>` (bandit), `eslint-disable-next-line <rule>`
  (ESLint), `# nosemgrep: <rule-id>` (Semgrep), a fingerprint in
  `.gitleaksignore` (gitleaks).
- A secret found by gitleaks must be rotated before it is added to
  `.gitleaksignore`: removing it from the code does not remove it from the git
  history.

## API contract types

The backend's FastAPI OpenAPI schema is the source of truth for frontend API
types. Start the backend, then regenerate the TypeScript contract types when
backend routes or Pydantic schemas change:

```bash
cd frontend
npm run generate:api
```

This updates `frontend/types/generated.ts`. The domain types in
`frontend/types/` are aliases over the generated schemas, so API shape changes
surface as frontend type-checking errors.

## Configuration

Use the example environment files as a starting point. Do not commit local
`.env` files or production credentials. `SECRET_KEY` is required and has no
default: generate a unique value for every environment. The key that was
previously committed to this repository is rejected at startup.
