"""Security headers of the API responses."""

import pytest
from fastapi.testclient import TestClient

from src.core.config import settings
from src.core.security_headers import API_SECURITY_HEADERS
from src.main import app

client = TestClient(app)


def _assert_security_headers(response) -> None:
    for name, value in API_SECURITY_HEADERS.items():
        assert response.headers[name] == value


def test_api_responses_carry_security_headers() -> None:
    _assert_security_headers(client.get("/health"))


def test_error_responses_carry_security_headers() -> None:
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401
    _assert_security_headers(response)


def test_csrf_rejections_carry_security_headers() -> None:
    # A write with a session cookie and no Origin is rejected before routing
    with_cookie = TestClient(app, cookies={settings.ACCESS_COOKIE_NAME: "x"})
    response = with_cookie.post("/api/v1/accounts", json={})
    assert response.status_code == 403
    _assert_security_headers(response)


def test_interactive_docs_keep_their_own_policy() -> None:
    """Swagger UI loads its scripts from a CDN: the strict policy would break it."""
    if not settings.API_DOCS_ENABLED:
        pytest.skip("API docs are disabled in this configuration")
    response = client.get("/docs")
    assert response.status_code == 200
    assert "Content-Security-Policy" not in response.headers
