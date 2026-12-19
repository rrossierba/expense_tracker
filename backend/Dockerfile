# Targets:
#   dev  - development: dev dependencies, `fastapi dev` with auto-reload (compose.yaml)
#   prod - production: no dev dependencies, `fastapi run` (compose.prod.yaml)

FROM python:3.13-slim-bookworm AS base

# uv binary for package management, pinned for reproducible builds
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/

# Unprivileged user that runs the application (the container must not run as root)
RUN groupadd --system --gid 1000 app \
    && useradd --system --uid 1000 --gid app --create-home app

WORKDIR /app
RUN chown app:app /app

ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH="/app"

# Everything below runs as the unprivileged user, so .venv and the uv cache
# belong to it
USER app

# Runtime dependencies first (layer caching)
COPY --chown=app:app pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# Application code and Alembic migrations
COPY --chown=app:app alembic.ini ./
COPY --chown=app:app migrations ./migrations
COPY --chown=app:app src ./src
RUN uv sync --frozen --no-dev

ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000


FROM base AS dev
# Adds the dev dependency group (tests, linters, security tools)
RUN uv sync --frozen
CMD ["sh", "-c", "alembic upgrade head && fastapi dev src/main.py --host 0.0.0.0 --port 8000"]


FROM base AS prod
ENV ENVIRONMENT=production
# Behind a reverse proxy, set FORWARDED_ALLOW_IPS to the proxy's address so the
# client IP used by the login rate limits comes from X-Forwarded-For.
CMD ["sh", "-c", "alembic upgrade head && fastapi run src/main.py --host 0.0.0.0 --port 8000 --proxy-headers"]
