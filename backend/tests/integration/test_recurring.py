"""Recurring transactions: automatic creation, confirmation and skipping."""

import asyncio
import secrets
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from dateutil.relativedelta import relativedelta
from httpx import AsyncClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.core.exceptions import ConflictException
from src.modules.accounts.models import Account
from src.modules.auth.models import User
from src.modules.transactions.models import (
    RecurrenceFrequency,
    RecurringTransaction,
    Transaction,
    TransactionType,
)
from src.modules.transactions.schemas import OccurrenceConfirm
from src.modules.transactions.service import recurring_service
from tests.integration.helpers import AuthHeaders, create_account, get_balance

TODAY = datetime.now(UTC).date()


async def _create(client: AsyncClient, headers: AuthHeaders, **fields) -> dict:
    response = await client.post("/recurring-transactions", json=fields, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def _transactions(client: AsyncClient, headers: AuthHeaders) -> list[dict]:
    return (await client.get("/transactions", headers=headers)).json()


async def test_due_auto_items_are_created_with_catch_up(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="1000.00")
    start = TODAY - relativedelta(months=2)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="100.00",
        type="EXPENSE",
        frequency="MONTHLY",
        start_date=start.isoformat(),
        auto_create=True,
        payee="Affitto",
    )

    created = await recurring_service.process_due(db_session)
    assert created == 3  # two months ago, last month, this month
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("700.00")
    transactions = await _transactions(client, auth_headers)
    assert {tx["payee"] for tx in transactions} == {"Affitto"}

    listed = (await client.get("/recurring-transactions", headers=auth_headers)).json()
    assert listed[0]["id"] == item["id"]
    assert date.fromisoformat(listed[0]["next_execution_date"]) > TODAY

    # Running again creates nothing new
    assert await recurring_service.process_due(db_session) == 0


async def test_manual_items_wait_for_the_user(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="10.00",
        type="EXPENSE",
        frequency="WEEKLY",
        start_date=(TODAY - relativedelta(weeks=1)).isoformat(),
    )
    assert await recurring_service.process_due(db_session) == 0

    due_date = item["next_execution_date"]
    confirmed = await client.post(
        f"/recurring-transactions/{item['id']}/confirm",
        json={"due_date": due_date},
        headers=auth_headers,
    )
    assert confirmed.status_code == 201, confirmed.text
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("90.00")

    # The same request again does not act on the next occurrence, due as well
    for action in ("confirm", "skip"):
        repeated = await client.post(
            f"/recurring-transactions/{item['id']}/{action}",
            json={"due_date": due_date},
            headers=auth_headers,
        )
        assert repeated.status_code == 409
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("90.00")

    skipped = await client.post(
        f"/recurring-transactions/{item['id']}/skip",
        json={"due_date": TODAY.isoformat()},
        headers=auth_headers,
    )
    assert skipped.status_code == 200
    assert date.fromisoformat(skipped.json()["next_execution_date"]) > TODAY
    assert len(await _transactions(client, auth_headers)) == 1

    not_due = await client.post(
        f"/recurring-transactions/{item['id']}/confirm",
        json={"due_date": skipped.json()["next_execution_date"]},
        headers=auth_headers,
    )
    assert not_due.status_code == 400


async def test_end_date_deactivates_the_item(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    start = TODAY - relativedelta(days=5)
    await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="1.00",
        type="EXPENSE",
        frequency="DAILY",
        start_date=start.isoformat(),
        end_date=(start + relativedelta(days=2)).isoformat(),
        auto_create=True,
    )
    assert await recurring_service.process_due(db_session) == 3
    listed = (await client.get("/recurring-transactions", headers=auth_headers)).json()
    assert listed[0]["is_active"] is False


@pytest.mark.parametrize("auto_create", [True, False])
async def test_finished_items_cannot_be_resumed(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession, auto_create: bool
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    start = TODAY - relativedelta(days=5)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="1.00",
        type="EXPENSE",
        frequency="DAILY",
        start_date=start.isoformat(),
        end_date=start.isoformat(),
        auto_create=auto_create,
    )
    url = f"/recurring-transactions/{item['id']}"
    if auto_create:
        assert await recurring_service.process_due(db_session) == 1
    else:
        confirmed = await client.post(
            f"{url}/confirm", json={"due_date": start.isoformat()}, headers=auth_headers
        )
        assert confirmed.status_code == 201

    resumed = await client.patch(url, json={"is_active": True}, headers=auth_headers)
    assert resumed.status_code == 400
    await db_session.rollback()  # as at the end of a failed request
    assert await recurring_service.process_due(db_session) == 0
    assert len(await _transactions(client, auth_headers)) == 1

    # With a later end date there are occurrences left
    extended = await client.patch(
        url, json={"is_active": True, "end_date": TODAY.isoformat()}, headers=auth_headers
    )
    assert extended.status_code == 200, extended.text
    assert extended.json()["is_active"] is True


async def test_an_end_date_before_the_next_occurrence_finishes_the_item(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers, initial_balance="100.00")
    start = TODAY - relativedelta(days=5)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="1.00",
        type="EXPENSE",
        frequency="WEEKLY",
        start_date=start.isoformat(),
        auto_create=True,
    )
    assert await recurring_service.process_due(db_session) == 1

    updated = await client.patch(
        f"/recurring-transactions/{item['id']}",
        json={"end_date": TODAY.isoformat()},
        headers=auth_headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["is_active"] is False


async def test_an_occurrence_is_confirmed_with_another_amount_and_day(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers, initial_balance="500.00")
    due = TODAY - relativedelta(days=3)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="80.00",
        type="EXPENSE",
        frequency="MONTHLY",
        start_date=due.isoformat(),
    )
    url = f"/recurring-transactions/{item['id']}/confirm"
    paid = due + relativedelta(days=1)

    for amount in ("0", "-5", "1.234"):
        refused = await client.post(
            url, json={"due_date": due.isoformat(), "amount": amount}, headers=auth_headers
        )
        assert refused.status_code == 422

    confirmed = await client.post(
        url,
        json={
            "due_date": due.isoformat(),
            "amount": "93.47",
            "transaction_date": paid.isoformat(),
        },
        headers=auth_headers,
    )
    assert confirmed.status_code == 201, confirmed.text
    assert Decimal(confirmed.json()["amount"]) == Decimal("93.47")
    assert confirmed.json()["date"].startswith(paid.isoformat())
    assert await get_balance(client, auth_headers, account["id"]) == Decimal("406.53")

    # The recurring item keeps its amount and its day of the month
    [listed] = (await client.get("/recurring-transactions", headers=auth_headers)).json()
    assert Decimal(listed["amount"]) == Decimal("80.00")
    assert listed["next_execution_date"] == (due + relativedelta(months=1)).isoformat()


async def _confirm(client: AsyncClient, headers: AuthHeaders, item_id: str) -> str:
    """Confirm the due occurrence and return the next date of the item."""

    async def next_date() -> str:
        listed = (await client.get("/recurring-transactions", headers=headers)).json()
        return next(item["next_execution_date"] for item in listed if item["id"] == item_id)

    confirmed = await client.post(
        f"/recurring-transactions/{item_id}/confirm",
        json={"due_date": await next_date()},
        headers=headers,
    )
    assert confirmed.status_code == 201, confirmed.text
    return await next_date()


@pytest.mark.parametrize(
    ("created", "changes", "following"),
    [
        # The new day is kept, instead of going back to the 1st
        (
            {"frequency": "MONTHLY", "start_date": "2025-01-01"},
            {"next_execution_date": "2025-02-15"},
            "2025-03-15",
        ),
        # The new frequency counts from the next date, not from the first one
        (
            {
                "frequency": "WEEKLY",
                "start_date": "2025-01-06",
                "next_execution_date": "2025-02-03",
            },
            {"frequency": "MONTHLY"},
            "2025-03-03",
        ),
        # Earlier than the start date
        (
            {"frequency": "MONTHLY", "start_date": "2025-02-10"},
            {"next_execution_date": "2025-01-20"},
            "2025-02-20",
        ),
        # Other changes keep the 31st, also when date and frequency are sent unchanged
        (
            {
                "frequency": "MONTHLY",
                "start_date": "2025-01-31",
                "next_execution_date": "2025-02-28",
            },
            {
                "amount": "20.00",
                "frequency": "MONTHLY",
                "next_execution_date": "2025-02-28",
            },
            "2025-03-31",
        ),
    ],
)
async def test_occurrences_follow_a_changed_date_or_frequency(
    client: AsyncClient,
    auth_headers: AuthHeaders,
    created: dict,
    changes: dict,
    following: str,
) -> None:
    account = await create_account(client, auth_headers)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="10.00",
        type="EXPENSE",
        **created,
    )
    updated = await client.patch(
        f"/recurring-transactions/{item['id']}", json=changes, headers=auth_headers
    )
    assert updated.status_code == 200, updated.text
    assert await _confirm(client, auth_headers, item["id"]) == following


async def test_a_changed_date_must_not_be_after_the_end(
    client: AsyncClient, auth_headers: AuthHeaders, db_session: AsyncSession
) -> None:
    account = await create_account(client, auth_headers)
    item = await _create(
        client,
        auth_headers,
        account_id=account["id"],
        amount="10.00",
        type="EXPENSE",
        frequency="MONTHLY",
        start_date="2025-01-01",
        end_date="2025-06-30",
    )
    url = f"/recurring-transactions/{item['id']}"
    refused = await client.patch(
        url, json={"next_execution_date": "2025-07-01"}, headers=auth_headers
    )
    assert refused.status_code == 400
    await db_session.rollback()  # as at the end of a failed request

    # Once moved, the item can still be ended before its next date
    moved = await client.patch(
        url, json={"next_execution_date": "2025-02-15"}, headers=auth_headers
    )
    assert moved.status_code == 200, moved.text
    ended = await client.patch(url, json={"end_date": "2025-02-01"}, headers=auth_headers)
    assert ended.status_code == 200, ended.text
    assert ended.json()["is_active"] is False


async def test_invalid_items_are_refused(
    client: AsyncClient, create_user
) -> None:
    owner = await create_user()
    other = await create_user()
    account = await create_account(client, owner)
    base = {
        "account_id": account["id"],
        "amount": "10.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": TODAY.isoformat(),
    }

    custom = await client.post(
        "/recurring-transactions", json={**base, "frequency": "CUSTOM"}, headers=owner
    )
    transfer = await client.post(
        "/recurring-transactions", json={**base, "type": "TRANSFER"}, headers=owner
    )
    foreign_account = await client.post("/recurring-transactions", json=base, headers=other)
    bad_dates = await client.post(
        "/recurring-transactions",
        json={**base, "end_date": (TODAY - relativedelta(days=1)).isoformat()},
        headers=owner,
    )
    next_past_end = await client.post(
        "/recurring-transactions",
        json={
            **base,
            "end_date": TODAY.isoformat(),
            "next_execution_date": (TODAY + relativedelta(days=1)).isoformat(),
        },
        headers=owner,
    )
    assert next_past_end.status_code == 422
    assert custom.status_code == 422
    assert transfer.status_code == 400
    assert foreign_account.status_code == 404
    assert bad_dates.status_code == 422

    item = await _create(client, owner, **base)
    response = await client.post(
        f"/recurring-transactions/{item['id']}/confirm",
        json={"due_date": item["next_execution_date"]},
        headers=other,
    )
    assert response.status_code == 404


async def test_a_failing_item_does_not_block_the_others(
    client: AsyncClient, create_user, db_session: AsyncSession
) -> None:
    """One user's broken item must not stop the job for everybody."""
    items = {}
    accounts = {}
    users = {name: await create_user() for name in ("before", "broken", "after")}
    for name, headers in users.items():
        accounts[name] = await create_account(client, headers, initial_balance="100.00")
        items[name] = await _create(
            client,
            headers,
            account_id=accounts[name]["id"],
            amount="10.00",
            type="EXPENSE",
            frequency="YEARLY",
            start_date=TODAY.isoformat(),
            auto_create=True,
        )
    # Local noon of this day is before year 1 in UTC: the database refuses it.
    # The API does not accept such a date, so it is written directly.
    await client.patch("/auth/me", json={"timezone": "Etc/GMT-14"}, headers=users["broken"])
    await db_session.execute(
        update(RecurringTransaction)
        .where(RecurringTransaction.id == items["broken"]["id"])
        .values(start_date=date.min, next_execution_date=date.min)
    )
    await db_session.commit()

    assert await recurring_service.process_due(db_session) == 2

    for name, expected in (("before", "90.00"), ("broken", "100.00"), ("after", "90.00")):
        balance = await get_balance(client, users[name], accounts[name]["id"])
        assert balance == Decimal(expected), name


@pytest.mark.parametrize("bad_date", ["0001-01-01", "1999-12-31", "2101-01-01", "9999-12-31"])
async def test_dates_out_of_range_are_refused(
    client: AsyncClient, auth_headers: AuthHeaders, bad_date: str
) -> None:
    account = await create_account(client, auth_headers)
    base = {
        "account_id": account["id"],
        "amount": "10.00",
        "type": "EXPENSE",
        "frequency": "MONTHLY",
        "start_date": TODAY.isoformat(),
    }
    created = await client.post(
        "/recurring-transactions", json={**base, "start_date": bad_date}, headers=auth_headers
    )
    assert created.status_code == 422

    item = await _create(client, auth_headers, **base)
    for field in ("next_execution_date", "end_date"):
        updated = await client.patch(
            f"/recurring-transactions/{item['id']}", json={field: bad_date}, headers=auth_headers
        )
        assert updated.status_code == 422, field


async def test_transaction_dates_are_limited(
    client: AsyncClient, auth_headers: AuthHeaders
) -> None:
    account = await create_account(client, auth_headers)
    base = {"account_id": account["id"], "amount": "10.00", "type": "EXPENSE"}

    async def create(when: str) -> int:
        response = await client.post(
            "/transactions", json={**base, "date": when}, headers=auth_headers
        )
        return response.status_code

    # Midnight of 1 January 2000 in Rome, sent in UTC
    assert await create("1999-12-31T23:00:00Z") == 201
    assert await create("2100-12-31T12:00:00Z") == 201
    assert await create("1999-12-30T12:00:00Z") == 422
    assert await create("2101-01-02T12:00:00Z") == 422


async def test_simultaneous_confirmations_create_one_transaction(
    migrated_database: str,
) -> None:
    """Two connections, as in two requests: the data is committed, then deleted."""
    engine = create_async_engine(migrated_database)
    sessions = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    due_date = TODAY - relativedelta(weeks=3)  # the next occurrences are due as well
    user = User(email=f"user-{secrets.token_hex(6)}@example.com", password_hash="unused")
    try:
        async with sessions() as db:
            db.add(user)
            await db.flush()
            account = Account(user_id=user.id, name="Conto")
            db.add(account)
            await db.flush()
            item = RecurringTransaction(
                user_id=user.id,
                account_id=account.id,
                amount=Decimal("10.00"),
                type=TransactionType.EXPENSE,
                frequency=RecurrenceFrequency.WEEKLY,
                start_date=due_date,
                next_execution_date=due_date,
            )
            db.add(item)
            await db.commit()

        action = OccurrenceConfirm(due_date=due_date)
        async with sessions() as first, sessions() as second:
            # The first request has read the item and not committed yet
            await recurring_service._due_item(first, item.id, user, due_date)
            waiting = asyncio.create_task(
                recurring_service.confirm_occurrence(second, item.id, user, action)
            )
            done, _ = await asyncio.wait({waiting}, timeout=0.5)
            assert not done
            await recurring_service.confirm_occurrence(first, item.id, user, action)
            with pytest.raises(ConflictException):
                await waiting

        async with sessions() as db:
            count = select(func.count()).where(Transaction.user_id == user.id)
            assert (await db.execute(count)).scalar_one() == 1
    finally:
        async with sessions() as db:
            await db.execute(delete(User).where(User.id == user.id))
            await db.commit()
        await engine.dispose()
