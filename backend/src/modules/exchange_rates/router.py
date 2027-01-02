"""API routes of the exchange rates (`/exchange-rates`)."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, status
from sqlalchemy import select

from src.core.dependencies import CurrentUser, DBSession
from src.core.periods import InputDate
from src.modules.accounts.models import Account
from src.modules.exchange_rates.schemas import (
    ConversionRateResponse,
    CurrencyCode,
    ExchangeRateResponse,
    ManualRateCreate,
    PairRateResponse,
)
from src.modules.exchange_rates.service import exchange_rate_service, load_rate_book

router = APIRouter(prefix="/exchange-rates", tags=["Exchange rates"])


@router.get(
    "/current",
    response_model=list[ConversionRateResponse],
    summary="Rates used today to convert each account currency into the base currency",
)
async def get_current_rates(
    current_user: CurrentUser, db: DBSession
) -> list[ConversionRateResponse]:
    """For each currency of the user's accounts other than the base currency,
    the rate that converts it today, with its date and source.

    Rate, date and source are null when no rate is known for a currency.
    """
    base = current_user.base_currency
    currencies = set(
        (
            await db.execute(
                select(Account.currency)
                .where(Account.user_id == current_user.id)
                .distinct()
            )
        ).scalars()
    ) - {base}
    book = await load_rate_book(db, current_user.id, currencies | {base})
    today = datetime.now(UTC).date()
    responses = []
    for currency in sorted(currencies):
        applied = book.rate(currency, base, today)
        responses.append(
            ConversionRateResponse(
                currency=currency,
                base_currency=base,
                rate=applied.rate if applied else None,
                rate_date=applied.rate_date if applied else None,
                source=applied.source if applied else None,
            )
        )
    return responses


@router.get(
    "/pair",
    response_model=PairRateResponse,
    summary="Rate between two currencies on a given day",
)
async def get_pair_rate(
    base_currency: CurrencyCode,
    quote_currency: CurrencyCode,
    on: InputDate,
    current_user: CurrentUser,
    db: DBSession,
) -> PairRateResponse:
    """The rate to suggest for a transfer: 1 `base_currency` = `rate` `quote_currency`.

    The user's manual rates come before the ECB ones, as in the totals.
    """
    return await exchange_rate_service.get_pair_rate(
        db, current_user.id, base_currency, quote_currency, on
    )


@router.get(
    "/manual",
    response_model=list[ExchangeRateResponse],
    summary="List the manual exchange rates of the current user",
)
async def list_manual_rates(current_user: CurrentUser, db: DBSession):
    """List the user's manual rates, most recent first."""
    return await exchange_rate_service.list_manual(db, current_user.id)


@router.post(
    "/manual",
    response_model=ExchangeRateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add a manual exchange rate (replaces one for the same pair and date)",
)
async def save_manual_rate(
    rate_in: ManualRateCreate, current_user: CurrentUser, db: DBSession
):
    """Save a manual rate; it takes precedence over the ECB rates for this user.

    A rate for the same pair and date is replaced.
    """
    return await exchange_rate_service.save_manual(db, current_user.id, rate_in)


@router.delete(
    "/manual/{rate_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a manual exchange rate",
)
async def delete_manual_rate(
    rate_id: uuid.UUID, current_user: CurrentUser, db: DBSession
) -> None:
    """Delete one of the user's manual rates."""
    await exchange_rate_service.delete_manual(db, current_user.id, rate_id)
