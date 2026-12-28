"""Values the database cannot store are refused with a 422 instead of failing
there with a 500, and database errors never show the users' data."""

import logging
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from src import main
from src.core.database import Base, engine
from src.core.schemas import PartialUpdate
from src.modules.accounts.models import Account
from src.modules.accounts.schemas import AccountUpdate
from src.modules.accounts.service import AccountService
from src.modules.budgets.models import Budget, SavingsGoal
from src.modules.budgets.schemas import BudgetUpdate, SavingsGoalUpdate
from src.modules.categories.models import Category, Tag
from src.modules.categories.schemas import CategoryUpdate, TagUpdate
from src.modules.transactions.models import RecurringTransaction, Transaction
from src.modules.transactions.schemas import RecurringTransactionUpdate, TransactionUpdate
from tests.integration.helpers import (
    AuthHeaders,
    create_account,
    create_transaction,
    now_iso,
)

MAX_AMOUNT = "999999999999.99"  # Numeric(14, 2)
TOO_MUCH = "1000000000000.00"
LONG_COLOR = "c" * 31
LONG_ICON = "i" * 51


def test_database_errors_do_not_include_the_parameters() -> None:
    """They hold the users' data, and errors end up in the logs."""
    assert engine.sync_engine.hide_parameters is True


async def _created(client: AsyncClient, headers: AuthHeaders, path: str, body: dict) -> str:
    response = await client.post(path, json=body, headers=headers)
    assert response.status_code == 201, response.text
    return f"{path}/{response.json()['id']}"


async def test_oversized_values_are_refused_on_creation(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance=MAX_AMOUNT)
    transaction = {
        "account_id": account["id"],
        "amount": "1.00",
        "type": "EXPENSE",
        "date": now_iso(),
    }
    recurring = {
        "account_id": account["id"],
        "amount": "1.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": "2026-01-01",
    }
    cases: list[tuple[str, dict[str, Any]]] = [
        ("/accounts", {"name": "x", "initial_balance": TOO_MUCH}),
        ("/accounts", {"name": "x", "initial_balance": f"-{TOO_MUCH}"}),
        ("/budgets", {"amount_limit": TOO_MUCH}),
        ("/savings-goals", {"name": "x", "target_amount": TOO_MUCH}),
    ]
    for path, base in (("/transactions", transaction), ("/recurring-transactions", recurring)):
        cases += [
            (path, {**base, "amount": TOO_MUCH}),
            (path, {**base, "exchange_rate": "10000000000"}),  # Numeric(20, 10)
            (path, {**base, "exchange_rate": "0.00000000001"}),
            (path, {**base, "description": "d" * 1001}),
        ]
    for path, body in cases:
        response = await client.post(path, json=body, headers=auth_headers)
        assert response.status_code == 422, (path, body)


async def test_oversized_values_are_refused_on_update(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    transaction = await create_transaction(client, auth_headers, account["id"], "1.00")
    recurring = {
        "account_id": account["id"],
        "amount": "1.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": "2026-01-01",
    }
    style = [{"color": LONG_COLOR}, {"icon": LONG_ICON}]
    movement = [
        {"amount": TOO_MUCH},
        {"exchange_rate": "10000000000"},
        {"description": "d" * 1001},
    ]
    cases = {
        f"/accounts/{account['id']}": style,
        await _created(client, auth_headers, "/categories", {"name": "x"}): style,
        await _created(client, auth_headers, "/tags", {"name": "x"}): [{"color": LONG_COLOR}],
        await _created(
            client, auth_headers, "/savings-goals", {"name": "x", "target_amount": "1.00"}
        ): [*style, {"target_amount": TOO_MUCH}],
        await _created(client, auth_headers, "/budgets", {"amount_limit": "1.00"}): [
            {"amount_limit": TOO_MUCH}
        ],
        f"/transactions/{transaction['id']}": movement,
        await _created(client, auth_headers, "/recurring-transactions", recurring): movement,
    }
    for path, bodies in cases.items():
        for body in bodies:
            response = await client.patch(path, json=body, headers=auth_headers)
            assert response.status_code == 422, (path, body)


async def test_the_largest_values_are_accepted(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance=MAX_AMOUNT)
    await create_transaction(
        client, auth_headers, account["id"], MAX_AMOUNT, description="d" * 1000
    )
    response = await client.patch(
        f"/accounts/{account['id']}", json={"color": "c" * 30, "icon": "i" * 50},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text


async def test_deposits_cannot_exceed_the_largest_amount(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    goal = await _created(
        client, auth_headers, "/savings-goals", {"name": "x", "target_amount": "1.00"}
    )
    first = await client.post(f"{goal}/deposit", json={"amount": MAX_AMOUNT}, headers=auth_headers)
    assert first.status_code == 200, first.text
    second = await client.post(f"{goal}/deposit", json={"amount": "0.01"}, headers=auth_headers)
    assert second.status_code == 400


@pytest.mark.parametrize("offset", [2**31, 10**30])
async def test_huge_offsets_are_refused(
    client: AsyncClient, auth_headers: AuthHeaders, offset: int
) -> None:
    response = await client.get(f"/transactions?offset={offset}", headers=auth_headers)
    assert response.status_code == 422


# ------------------------------------------------------------------------------
# null, NUL characters and dates in the filters
# ------------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("schema", "model"),
    [
        (AccountUpdate, Account),
        (BudgetUpdate, Budget),
        (CategoryUpdate, Category),
        (RecurringTransactionUpdate, RecurringTransaction),
        (SavingsGoalUpdate, SavingsGoal),
        (TagUpdate, Tag),
        (TransactionUpdate, Transaction),
    ],
)
def test_updates_accept_null_only_for_nullable_columns(
    schema: type[PartialUpdate], model: type[Base]
) -> None:
    columns = model.__table__.columns
    nullable = {
        name for name in schema.model_fields if name in columns and columns[name].nullable
    }
    # Not a column: null leaves the tags as they are
    assert schema.nullable_fields - {"tag_ids"} == nullable


async def test_null_is_refused_for_required_fields_only(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    path = f"/accounts/{account['id']}"
    for field in ("name", "type", "is_archived"):
        response = await client.patch(path, json={field: None}, headers=auth_headers)
        assert response.status_code == 422, field
        assert response.json()["detail"][0]["loc"] == ["body", field]

    await client.patch(path, json={"color": "red"}, headers=auth_headers)
    cleared = await client.patch(path, json={"color": None}, headers=auth_headers)
    assert cleared.status_code == 200
    assert cleared.json()["color"] is None


async def test_text_with_a_nul_character_is_refused(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    bad = "a\x00b"
    account = await create_account(client, auth_headers)
    transaction = await create_transaction(client, auth_headers, account["id"], "1.00")
    movement = {"account_id": account["id"], "amount": "1.00", "type": "EXPENSE"}
    created = {
        "/accounts": {"name": bad},
        "/categories": {"name": bad},
        "/tags": {"name": bad},
        "/savings-goals": {"name": bad, "target_amount": "1.00"},
        "/transactions": {**movement, "date": now_iso(), "description": bad},
        "/recurring-transactions": {
            **movement, "frequency": "MONTHLY", "start_date": "2026-01-01", "payee": bad
        },
    }
    for path, body in created.items():
        response = await client.post(path, json=body, headers=auth_headers)
        assert response.status_code == 422, path
    for path, body in (
        (f"/accounts/{account['id']}", {"name": bad}),
        (f"/transactions/{transaction['id']}", {"payee": bad}),
    ):
        response = await client.patch(path, json=body, headers=auth_headers)
        assert response.status_code == 422, path


async def test_search_with_a_nul_character_is_refused(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    response = await client.get("/transactions?search=a%00b", headers=auth_headers)
    assert response.status_code == 422


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("POST", "/auth/register", r'{"email": "a\ud800@example.com", "password": "Abcdef123456!"}'),
        ("POST", "/auth/register", r'{"email": "a@example.com", "password": "Abcdef123456!\ud800"}'),
        ("POST", "/auth/login", r'{"email": "a@example.com", "password": "\ud800"}'),
        ("POST", "/auth/login", r'{"\ud800": "x"}'),
        ("PATCH", "/auth/me", r'{"timezone": "\ud800"}'),
        ("POST", "/accounts", r'{"name": "\ud800"}'),
        ("POST", "/accounts", '{"name": "x", "initial_balance": NaN}'),
        ("POST", "/savings-goals", '{"name": "x", "target_amount": Infinity}'),
    ],
)
async def test_values_that_cannot_be_repeated_are_refused(
    client: AsyncClient, auth_headers: AuthHeaders, method: str, path: str, body: str
) -> None:
    """Lone surrogates and non-finite numbers are valid for Python's JSON
    parser, but cannot be written in a response."""
    headers = {**auth_headers, "Content-Type": "application/json"}
    response = await client.request(method, path, content=body, headers=headers)
    assert response.status_code == 422


async def test_validation_errors_do_not_repeat_the_values(client: AsyncClient) -> None:
    body = {"email": "not-an-email", "password": "private-value"}
    response = await client.post("/auth/login", json=body)
    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", "email"]
    assert error["msg"]
    assert "input" not in error
    assert "private-value" not in response.text


@pytest.mark.parametrize("path", ["/transactions", "/analytics/summary", "/analytics/categories"])
@pytest.mark.parametrize("bad", ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00"])
async def test_extreme_dates_in_the_filters_are_refused(
    client: AsyncClient, auth_headers: AuthHeaders, path: str, bad: str
) -> None:
    valid = "2026-01-01T00:00:00Z"
    for params in (
        {"start_date": bad, "end_date": valid},
        {"start_date": valid, "end_date": bad},
    ):
        response = await client.get(path, params=params, headers=auth_headers)
        assert response.status_code == 422, params


# ------------------------------------------------------------------------------
# Unexpected database errors
# ------------------------------------------------------------------------------
async def test_database_errors_are_logged_without_their_message(
    client: AsyncClient, auth_headers: AuthHeaders, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def failing(db: AsyncSession, **_: object) -> None:
        await db.execute(text("SELECT CAST('private-value' AS integer)"))

    monkeypatch.setattr(AccountService, "get_user_accounts", staticmethod(failing))
    records: list[logging.LogRecord] = []
    handler = logging.Handler()
    handler.emit = records.append  # type: ignore[method-assign]
    # Running the migrations disables the loggers that already exist
    monkeypatch.setattr(main.logger, "disabled", False)
    main.logger.addHandler(handler)
    try:
        response = await client.get("/accounts", headers=auth_headers)
    finally:
        main.logger.removeHandler(handler)

    assert response.status_code == 500
    assert response.json() == {"detail": "Internal server error"}
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    (record,) = records
    line = logging.Formatter().format(record)
    assert "GET /accounts" in line
    assert "22P02" in line  # invalid_text_representation
    assert "private-value" not in line
