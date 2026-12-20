"""Security headers of the API responses.

The API answers only with JSON, so its Content-Security-Policy can forbid
everything: a response opened in the browser cannot run scripts, load
resources or be framed. The interactive docs (Swagger UI, ReDoc) load their
scripts from a CDN and are left out; they are disabled in production.
"""

from collections.abc import Mapping, MutableMapping

from src.core.config import settings

API_SECURITY_HEADERS: Mapping[str, str] = {
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}

DOCS_PATHS = frozenset({"/docs", "/docs/oauth2-redirect", "/redoc"})


def apply_security_headers(path: str, headers: MutableMapping[str, str]) -> None:
    """Add the API security headers to a response, unless already set.

    The docs pages (when enabled) are skipped: their CSP would block them.
    """
    if settings.API_DOCS_ENABLED and path in DOCS_PATHS:
        return
    for name, value in API_SECURITY_HEADERS.items():
        headers.setdefault(name, value)
