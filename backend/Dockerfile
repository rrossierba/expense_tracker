# Targets:
#   dev  - development: dev dependencies, `fastapi dev` with auto-reload (compose.yaml)
#   prod - production: no dev dependencies, `fastapi run` (compose.prod.yaml)

# Alpine: the Debian slim image carried about 250 known vulnerabilities in
# system packages with no fix available (scan: scripts/security-scan.sh).
FROM python:3.13-alpine AS base

# uv binary for package management, pinned for reproducible builds
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/

# Security fixes released after the base image was built. pip is removed: uv
# manages the packages, and pip's vendored copies of urllib3, setuptools and
# msgpack are flagged by the scan.
RUN apk upgrade --no-cache \
    && python -m pip uninstall --yes --quiet pip

# Unprivileged user that runs the application (the container must not run as root)
RUN addgroup -S -g 1000 app \
    && adduser -S -u 1000 -G app -h /home/app app

WORKDIR /app
RUN chown app:app /app

ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy
# No package cache in the image: it only adds size (and copies to scan)
ENV UV_NO_CACHE=1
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
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"]


FROM base AS dev
# Adds the dev dependency group (tests, linters, security tools)
RUN uv sync --frozen
CMD ["sh", "-c", "alembic upgrade head && fastapi dev src/main.py --host 0.0.0.0 --port 8000"]


FROM base AS prod
ENV ENVIRONMENT=production
# uv is only needed to install the packages, not to run the application
USER root
RUN rm /bin/uv /bin/uvx
USER app
# Behind a reverse proxy, set FORWARDED_ALLOW_IPS to the proxy's address so the
# client IP used by the login rate limits comes from X-Forwarded-For.
CMD ["sh", "-c", "alembic upgrade head && fastapi run src/main.py --host 0.0.0.0 --port 8000 --proxy-headers"]
