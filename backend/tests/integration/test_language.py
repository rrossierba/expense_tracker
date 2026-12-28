"""Language of the users: chosen at registration and changed in the profile."""

import secrets

from httpx import AsyncClient

from tests.integration.helpers import AuthHeaders


async def test_the_language_is_chosen_at_registration(client: AsyncClient) -> None:
    for language, expected in (("es", 201), ("fr", 422)):
        response = await client.post(
            "/auth/register",
            json={
                "email": f"user-{secrets.token_hex(6)}@example.com",
                "password": secrets.token_urlsafe(16),
                "language": language,
            },
        )
        assert response.status_code == expected, response.text
        if expected == 201:
            assert response.json()["language"] == language


async def test_the_language_can_be_changed(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    assert (await client.get("/auth/me", headers=auth_headers)).json()["language"] == "it"
    for language, status in (("en", 200), ("fr", 422)):
        response = await client.patch(
            "/auth/me", json={"language": language}, headers=auth_headers
        )
        assert response.status_code == status, response.text
    # Other changes leave it as it is
    await client.patch("/auth/me", json={"timezone": "Europe/Madrid"}, headers=auth_headers)
    assert (await client.get("/auth/me", headers=auth_headers)).json()["language"] == "en"
