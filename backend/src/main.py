"""FastAPI application: middlewares, routers and background jobs.

Run with `uvicorn src.main:app`, or `python -m src.main` in development.
"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

from src.core.config import settings
from src.core.csrf import CSRF_HEADER_NAME, csrf_failure
from src.core.logging_config import configure_logging
from src.core.rate_limit import client_ip
from src.core.security_headers import apply_security_headers
from src.core.security_log import client_ip_var, log_security_event
from src.modules.accounts.router import router as accounts_router
from src.modules.analytics.router import router as analytics_router
from src.modules.auth.router import router as auth_router
from src.modules.auth.service import run_refresh_token_cleanup
from src.modules.budgets.router import router as budgets_router
from src.modules.categories.router import router as categories_router
from src.modules.exchange_rates.router import router as exchange_rates_router
from src.modules.exchange_rates.service import run_ecb_updater
from src.modules.transaction_files.router import router as transaction_files_router
from src.modules.transactions.router import router as transactions_router
from src.modules.transactions.service import run_recurring_scheduler

configure_logging()

logger = logging.getLogger(__name__)


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Start the background jobs enabled in the settings and cancel them at shutdown.

    Jobs: ECB exchange rate updates, due recurring transactions and the
    cleanup of expired refresh tokens.
    """
    background: list[asyncio.Task] = []
    if settings.EXCHANGE_RATES_ECB_ENABLED:
        background.append(asyncio.create_task(run_ecb_updater()))
    if settings.RECURRING_TRANSACTIONS_ENABLED:
        background.append(asyncio.create_task(run_recurring_scheduler()))
    if settings.REFRESH_TOKEN_CLEANUP_ENABLED:
        background.append(asyncio.create_task(run_refresh_token_cleanup()))
    try:
        yield
    finally:
        for task in background:
            task.cancel()
        for task in background:
            with contextlib.suppress(asyncio.CancelledError):
                await task


app = FastAPI(
    lifespan=lifespan,
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    debug=settings.DEBUG,
    docs_url="/docs" if settings.API_DOCS_ENABLED else None,
    redoc_url="/redoc" if settings.API_DOCS_ENABLED else None,
    openapi_url="/openapi.json" if settings.API_DOCS_ENABLED else None,
)


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, exc: RequestValidationError) -> JSONResponse:
    """Answer 422 like FastAPI does, but without repeating the refused values.

    A lone surrogate, NaN or Infinity cannot be written in the response, which
    would become a 500. The values can also be passwords.
    """
    errors = [
        {key: value for key, value in error.items() if key != "input"}
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


@app.exception_handler(DBAPIError)
async def database_error(request: Request, exc: DBAPIError) -> JSONResponse:
    """Answer 500 to an unexpected database error, without logging its message.

    PostgreSQL's messages can quote the values of the row. The SQLSTATE code
    and the route are enough to find the cause.
    """
    logger.error(
        "Database error in %s %s: %s, SQLSTATE %s",
        request.method,
        getattr(request.scope.get("route"), "path", "?"),
        type(exc).__name__,
        getattr(exc.orig, "sqlstate", None),
    )
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.middleware("http")
async def csrf_protection(request: Request, call_next):
    """Reject cookie-authenticated writes without a valid Origin and CSRF token
    (see src/core/csrf.py)."""
    reason = csrf_failure(
        request.method, request.url.path, request.headers, request.cookies
    )
    if reason is not None:
        log_security_event(
            "csrf_rejected",
            level=logging.WARNING,
            reason=reason,
            method=request.method,
            path=request.url.path,
            origin=request.headers.get("origin"),
        )
        return JSONResponse(status_code=403, content={"detail": reason})
    return await call_next(request)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Added after the CSRF check, so it wraps it: its 403s get the headers too."""
    response = await call_next(request)
    apply_security_headers(request.url.path, response.headers)
    return response


@app.middleware("http")
async def request_context(request: Request, call_next):
    """Outermost of these middlewares: the client IP is known to every security
    event logged while handling the request (see src/core/security_log.py)."""
    token = client_ip_var.set(client_ip(request))
    try:
        return await call_next(request)
    finally:
        client_ip_var.reset(token)


# CORS middleware configuration (added last, so it wraps everything else and
# also answers preflight requests)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", CSRF_HEADER_NAME],
    expose_headers=[CSRF_HEADER_NAME, "Retry-After"],
)

# Mount module routers under API prefix
app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
app.include_router(accounts_router, prefix=settings.API_V1_PREFIX)
app.include_router(categories_router, prefix=settings.API_V1_PREFIX)
app.include_router(transactions_router, prefix=settings.API_V1_PREFIX)
app.include_router(transaction_files_router, prefix=settings.API_V1_PREFIX)
app.include_router(budgets_router, prefix=settings.API_V1_PREFIX)
app.include_router(analytics_router, prefix=settings.API_V1_PREFIX)
app.include_router(exchange_rates_router, prefix=settings.API_V1_PREFIX)

@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, str]:
    """Report that the API is up, with its version."""
    return {"status": "ok", "version": settings.VERSION}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "src.main:app",
        host="0.0.0.0",  # dev entrypoint, must be reachable from Docker # noqa: S104 # nosec B104
        port=8000,
        reload=settings.DEBUG,
        log_level="debug" if settings.DEBUG else "info",
    )