"""API routes of the transactions (`/transactions`) and recurring
transactions (`/recurring-transactions`).
"""

import uuid
from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from src.core.dependencies import CurrentUser, DBSession
from src.core.periods import InputDateTime
from src.core.schemas import QueryText
from src.modules.transactions.models import RecurringTransaction, Transaction, TransactionType
from src.modules.transactions.schemas import (
    OccurrenceAction,
    OccurrenceConfirm,
    RecurringTransactionCreate,
    RecurringTransactionResponse,
    RecurringTransactionUpdate,
    TransactionCreate,
    TransactionResponse,
    TransactionTotalsResponse,
    TransactionUpdate,
)
from src.modules.transactions.service import (
    TransactionFilters,
    recurring_service,
    transaction_service,
)

router = APIRouter(tags=["Transactions & Subscriptions"])


# ------------------------------------------------------------------------------
# Transactions Endpoints
# ------------------------------------------------------------------------------
@router.post(
    "/transactions",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Record a transaction (income, expense, or transfer)",
)
async def create_transaction(
    tx_in: TransactionCreate,
    current_user: CurrentUser,
    db: DBSession,
) -> Transaction:
    """Record a transaction on one of the user's accounts.

    A transfer needs a different destination account of the user; other
    types must not have one. `exchange_rate` must be 1 except for transfers
    between accounts in different currencies. Category and tags must be
    visible to the user.
    """
    return await transaction_service.create_transaction(
        db=db,
        user_id=current_user.id,
        tx_in=tx_in,
    )


def _transaction_filters(
    start_date: InputDateTime | None = Query(default=None),
    end_date: InputDateTime | None = Query(default=None),
    account_id: uuid.UUID | None = Query(default=None),
    category_id: uuid.UUID | None = Query(default=None),
    uncategorized: bool = Query(
        default=False, description="Only income and expenses without a category"
    ),
    tag_id: uuid.UUID | None = Query(default=None),
    tx_type: TransactionType | None = Query(default=None),
    search: QueryText | None = Query(
        default=None, description="Search by payee or description"
    ),
) -> TransactionFilters:
    """Filters in the query string, the same for the list and for its totals."""
    return TransactionFilters(
        start_date=start_date,
        end_date=end_date,
        account_id=account_id,
        category_id=category_id,
        uncategorized=uncategorized,
        tag_id=tag_id,
        tx_type=tx_type,
        search=search,
    )


Filters = Annotated[TransactionFilters, Depends(_transaction_filters)]


@router.get(
    "/transactions",
    response_model=list[TransactionResponse],
    summary="List transactions with filters and pagination",
)
async def list_transactions(
    current_user: CurrentUser,
    db: DBSession,
    filters: Filters,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=2**31 - 1),
) -> Sequence[Transaction]:
    """List the user's transactions, newest first, with optional filters.

    `account_id` matches both the source and the destination of transfers;
    `category_id` also matches its subcategories.
    """
    return await transaction_service.get_transactions(
        db=db, user_id=current_user.id, filters=filters, limit=limit, offset=offset
    )


# Before /transactions/{tx_id}, or "totals" would be read as an id
@router.get(
    "/transactions/totals",
    response_model=TransactionTotalsResponse,
    summary="Count and totals of the transactions that match the filters",
)
async def get_transaction_totals(
    current_user: CurrentUser, db: DBSession, filters: Filters
) -> TransactionTotalsResponse:
    """Income and expenses of all the transactions that `GET /transactions`
    lists with the same filters, not only of a page, in the base currency.
    """
    return await transaction_service.get_totals(db=db, user=current_user, filters=filters)


@router.get(
    "/transactions/{tx_id}",
    response_model=TransactionResponse,
    summary="Get single transaction details",
)
async def get_transaction(
    tx_id: uuid.UUID,
    current_user: CurrentUser,
    db: DBSession,
) -> Transaction:
    """Return one of the user's transactions with its tags."""
    return await transaction_service.get_transaction_by_id(
        db=db,
        tx_id=tx_id,
        user_id=current_user.id,
    )


@router.patch(
    "/transactions/{tx_id}",
    response_model=TransactionResponse,
    summary="Update transaction",
)
async def update_transaction(
    tx_id: uuid.UUID,
    tx_in: TransactionUpdate,
    current_user: CurrentUser,
    db: DBSession,
) -> Transaction:
    """Change the fields sent of a transaction; `tag_ids`, if sent, replaces the tags.

    The same rules as on creation apply to the result. A transaction that is
    no longer a transfer loses its destination account.
    """
    return await transaction_service.update_transaction(
        db=db,
        tx_id=tx_id,
        user_id=current_user.id,
        tx_in=tx_in,
    )


@router.delete(
    "/transactions/{tx_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete transaction",
)
async def delete_transaction(
    tx_id: uuid.UUID,
    current_user: CurrentUser,
    db: DBSession,
) -> None:
    """Delete one of the user's transactions."""
    await transaction_service.delete_transaction(
        db=db,
        tx_id=tx_id,
        user_id=current_user.id,
    )


# ------------------------------------------------------------------------------
# Recurring Transactions Endpoints
# ------------------------------------------------------------------------------
@router.post(
    "/recurring-transactions",
    response_model=RecurringTransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a recurring transaction or subscription",
)
async def create_recurring_transaction(
    recurring_in: RecurringTransactionCreate,
    current_user: CurrentUser,
    db: DBSession,
) -> RecurringTransaction:
    """Register a recurring transaction; the first occurrence defaults to `start_date`.

    Accounts, category and exchange rate follow the same rules as a
    single transaction.
    """
    return await recurring_service.create_recurring(
        db=db,
        user_id=current_user.id,
        recurring_in=recurring_in,
    )


@router.get(
    "/recurring-transactions",
    response_model=list[RecurringTransactionResponse],
    summary="List recurring transactions of user",
)
async def list_recurring_transactions(
    current_user: CurrentUser,
    db: DBSession,
) -> Sequence[RecurringTransaction]:
    """List the user's recurring transactions, the next due first."""
    return await recurring_service.get_user_recurring(
        db=db,
        user_id=current_user.id,
    )


@router.get(
    "/recurring-transactions/{recurring_id}",
    response_model=RecurringTransactionResponse,
    summary="Get recurring transaction details",
)
async def get_recurring_transaction(
    recurring_id: uuid.UUID,
    current_user: CurrentUser,
    db: DBSession,
) -> RecurringTransaction:
    """Return one of the user's recurring transactions."""
    return await recurring_service.get_by_id(
        db=db,
        recurring_id=recurring_id,
        user_id=current_user.id,
    )


@router.patch(
    "/recurring-transactions/{recurring_id}",
    response_model=RecurringTransactionResponse,
    summary="Update recurring transaction",
)
async def update_recurring_transaction(
    recurring_id: uuid.UUID,
    update_in: RecurringTransactionUpdate,
    current_user: CurrentUser,
    db: DBSession,
) -> RecurringTransaction:
    """Change the fields sent of a recurring transaction.

    The same rules as on creation apply to the result. A new next date or
    frequency restarts the occurrences from the next date.
    """
    return await recurring_service.update_recurring(
        db=db,
        recurring_id=recurring_id,
        user_id=current_user.id,
        update_in=update_in,
    )


@router.delete(
    "/recurring-transactions/{recurring_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete recurring transaction",
)
async def delete_recurring_transaction(
    recurring_id: uuid.UUID,
    current_user: CurrentUser,
    db: DBSession,
) -> None:
    """Delete a recurring transaction; transactions already created are kept."""
    await recurring_service.delete_recurring(
        db=db,
        recurring_id=recurring_id,
        user_id=current_user.id,
    )



@router.post(
    "/recurring-transactions/{recurring_id}/confirm",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create the transaction of the due occurrence and move to the next one",
)
async def confirm_recurring_occurrence(
    recurring_id: uuid.UUID,
    action: OccurrenceConfirm,
    current_user: CurrentUser,
    db: DBSession,
) -> Transaction:
    """Create the transaction of the due occurrence and return it.

    Its amount and day can differ from the usual ones: the recurring
    transaction and the next occurrences do not change.

    The occurrence must be active and due in the user's time zone, and still
    the next one: 409 if it was already confirmed, skipped or moved.
    """
    return await recurring_service.confirm_occurrence(
        db, recurring_id, current_user, action
    )


@router.post(
    "/recurring-transactions/{recurring_id}/skip",
    response_model=RecurringTransactionResponse,
    summary="Skip the due occurrence without creating a transaction",
)
async def skip_recurring_occurrence(
    recurring_id: uuid.UUID,
    action: OccurrenceAction,
    current_user: CurrentUser,
    db: DBSession,
) -> RecurringTransaction:
    """Move a due recurring transaction to its next occurrence without
    creating a transaction; 409 if the occurrence was already handled or moved.
    """
    return await recurring_service.skip_occurrence(
        db, recurring_id, current_user, action.due_date
    )
