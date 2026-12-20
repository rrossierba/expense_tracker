"""Exchange rates: ECB reference rates plus per-user manual rates.

Conversion rules (see RateBook.rate):
1. A manual rate of the user for the pair, direct or inverse, wins.
2. Otherwise the ECB rates are crossed through EUR.
For each source the rate used is the latest one on or before the requested
date; if all known rates are later, the earliest one is used. When no rate is
known at all the conversion returns None and callers report the currency as
unconverted instead of adding amounts in different currencies.
"""

import asyncio
import bisect
import logging
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation

import httpx
from defusedxml import ElementTree
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import NotFoundException
from src.modules.exchange_rates.models import ExchangeRate, RateSource
from src.modules.exchange_rates.schemas import ManualRateCreate

logger = logging.getLogger(__name__)

ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
ECB_HISTORY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml"
ECB_UPDATE_INTERVAL_SECONDS = 6 * 60 * 60  # the ECB publishes once a day, ~16:00 CET
CENT = Decimal("0.01")


@dataclass(frozen=True)
class AppliedRate:
    """A conversion rate together with the date and source it came from."""

    rate: Decimal  # 1 unit of the source currency = rate units of the target
    rate_date: date | None  # None when no rate was needed (same currency, EUR)
    source: RateSource | None


class _Series:
    """Rates of one pair, sorted by date."""

    def __init__(self) -> None:
        self.dates: list[date] = []
        self.rates: list[Decimal] = []

    def add(self, on: date, rate: Decimal) -> None:
        """Insert the rate of day `on`, keeping the series sorted."""
        i = bisect.bisect_left(self.dates, on)
        self.dates.insert(i, on)
        self.rates.insert(i, rate)

    def at(self, on: date) -> tuple[Decimal, date] | None:
        """Latest rate on or before `on`, with its date.

        The earliest rate if all are later; None if the series is empty.
        """
        if not self.dates:
            return None
        i = bisect.bisect_right(self.dates, on) - 1
        if i < 0:
            i = 0  # all rates are later than `on`: use the earliest
        return self.rates[i], self.dates[i]


class RateBook:
    """In-memory index of the rates of one user, for conversions without queries.

    Built from manual rows of the user and ECB rows (base EUR); see the
    module docstring for the rules applied.
    """

    def __init__(self, rows: list[ExchangeRate]) -> None:
        self._manual: dict[tuple[str, str], _Series] = defaultdict(_Series)
        self._ecb: dict[str, _Series] = defaultdict(_Series)
        for row in rows:
            if row.source == RateSource.MANUAL:
                self._manual[(row.base_currency, row.quote_currency)].add(
                    row.rate_date, row.rate
                )
            elif row.base_currency == "EUR":
                self._ecb[row.quote_currency].add(row.rate_date, row.rate)

    def _per_eur(self, currency: str, on: date) -> tuple[Decimal, date | None] | None:
        """Units of `currency` per 1 EUR on `on` with the ECB date, or None if unknown."""
        if currency == "EUR":
            return Decimal(1), None
        series = self._ecb.get(currency)
        return series.at(on) if series else None

    def rate(self, source: str, target: str, on: date) -> AppliedRate | None:
        """Rate that converts 1 unit of `source` into `target` on `on`.

        Returns:
            The applied rate, or None if no rate is known for the pair.
        """
        if source == target:
            return AppliedRate(Decimal(1), None, None)

        direct = self._manual.get((source, target))
        inverse = self._manual.get((target, source))
        candidates = []
        if direct and (found := direct.at(on)):
            candidates.append((found[1], found[0]))
        if inverse and (found := inverse.at(on)):
            candidates.append((found[1], Decimal(1) / found[0]))
        if candidates:
            # Prefer the most recent manual rate not after `on`
            not_after = [c for c in candidates if c[0] <= on] or candidates
            rate_date, rate = max(not_after, key=lambda c: c[0])
            return AppliedRate(rate, rate_date, RateSource.MANUAL)

        source_eur = self._per_eur(source, on)
        target_eur = self._per_eur(target, on)
        if source_eur is None or target_eur is None:
            return None
        dates = [d for d in (source_eur[1], target_eur[1]) if d is not None]
        return AppliedRate(
            target_eur[0] / source_eur[0], min(dates) if dates else None, RateSource.ECB
        )

    def convert(
        self, amount: Decimal, source: str, target: str, on: date
    ) -> Decimal | None:
        """`amount` of `source` converted into `target`, rounded to cents.

        Returns:
            The converted amount, or None if no rate is known for the pair.
        """
        applied = self.rate(source, target, on)
        if applied is None:
            return None
        return (amount * applied.rate).quantize(CENT)


class MoneyTotal:
    """Sum of amounts in several currencies, converted into one target currency."""

    def __init__(self, book: RateBook, target: str, on: date) -> None:
        self.book = book
        self.target = target
        self.on = on
        self.total = Decimal("0.00")
        self.unconverted: set[str] = set()

    def add(self, amount: Decimal, currency: str) -> Decimal | None:
        """Add `amount` in `currency` to the total.

        Returns:
            The converted amount, or None if it could not be converted: the
            currency is then recorded in `unconverted` and the total is unchanged.
        """
        converted = self.book.convert(amount, currency, self.target, self.on)
        if converted is None:
            self.unconverted.add(currency)
        else:
            self.total += converted
        return converted


async def load_rate_book(
    db: AsyncSession, user_id: uuid.UUID, currencies: set[str]
) -> RateBook:
    """All the rates needed to convert between `currencies` for one user."""
    wanted = {c.upper() for c in currencies}
    if len(wanted) <= 1:
        return RateBook([])
    stmt = select(ExchangeRate).where(
        (ExchangeRate.user_id == user_id)
        | (
            ExchangeRate.user_id.is_(None)
            & (ExchangeRate.source == RateSource.ECB)
            & ExchangeRate.quote_currency.in_(wanted)
        )
    )
    return RateBook(list((await db.execute(stmt)).scalars().all()))


# --- ECB reference rates ------------------------------------------------------


def parse_ecb_xml(content: bytes) -> list[tuple[date, str, Decimal]]:
    """(date, currency, units per 1 EUR) from an ECB eurofxref XML file."""
    root = ElementTree.fromstring(content)
    rates: list[tuple[date, str, Decimal]] = []
    for day in root.iter():
        if not day.tag.endswith("Cube") or "time" not in day.attrib:
            continue
        on = date.fromisoformat(day.attrib["time"])
        for item in day:
            currency = item.attrib.get("currency", "")
            try:
                rate = Decimal(item.attrib.get("rate", ""))
            except InvalidOperation:
                continue
            if len(currency) == 3 and currency.isalpha() and rate > 0:
                rates.append((on, currency.upper(), rate))
    return rates


async def store_ecb_rates(
    db: AsyncSession, rates: list[tuple[date, str, Decimal]]
) -> int:
    """Insert ECB rates (date, currency, units per EUR) that are not stored yet.

    Returns:
        The number of rates actually inserted.
    """
    inserted = 0
    # Batches keep each statement well below PostgreSQL's parameter limit
    for i in range(0, len(rates), 1000):
        stmt = (
            insert(ExchangeRate)
            .values(
                [
                    {
                        "id": uuid.uuid4(),
                        "user_id": None,
                        "base_currency": "EUR",
                        "quote_currency": currency,
                        "rate": rate,
                        "rate_date": on,
                        "source": RateSource.ECB,
                    }
                    for on, currency, rate in rates[i : i + 1000]
                ]
            )
            .on_conflict_do_nothing(constraint="uq_exchange_rates_pair_date")
            .returning(ExchangeRate.id)
        )
        inserted += len((await db.execute(stmt)).all())
    await db.commit()
    return inserted


async def update_ecb_rates(db: AsyncSession, client: httpx.AsyncClient) -> int:
    """Download the latest ECB rates (the last 90 days on the first run)."""
    has_rates = await db.scalar(
        select(ExchangeRate.id).where(ExchangeRate.source == RateSource.ECB).limit(1)
    )
    url = ECB_DAILY_URL if has_rates else ECB_HISTORY_URL
    response = await client.get(url, timeout=30)
    response.raise_for_status()
    return await store_ecb_rates(db, parse_ecb_xml(response.content))


async def run_ecb_updater() -> None:
    """Background task: refresh the ECB rates now and every few hours."""
    from src.core.database import async_session_maker

    async with httpx.AsyncClient(follow_redirects=False) as client:
        while True:
            try:
                async with async_session_maker() as db:
                    inserted = await update_ecb_rates(db, client)
                logger.info("ECB exchange rates updated: %d new rates", inserted)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Could not update the ECB exchange rates")
            await asyncio.sleep(ECB_UPDATE_INTERVAL_SECONDS)


# --- Manual rates ---------------------------------------------------------------


class ExchangeRateService:
    """Management of the manual exchange rates of a user."""

    @staticmethod
    async def list_manual(db: AsyncSession, user_id: uuid.UUID) -> list[ExchangeRate]:
        """Manual rates of `user_id`, most recent first."""
        stmt = (
            select(ExchangeRate)
            .where(ExchangeRate.user_id == user_id)
            .order_by(ExchangeRate.rate_date.desc(), ExchangeRate.base_currency)
        )
        return list((await db.execute(stmt)).scalars().all())

    @staticmethod
    async def save_manual(
        db: AsyncSession, user_id: uuid.UUID, rate_in: ManualRateCreate
    ) -> ExchangeRate:
        """Create the rate, or replace the one for the same pair and date."""
        stmt = select(ExchangeRate).where(
            ExchangeRate.user_id == user_id,
            ExchangeRate.base_currency == rate_in.base_currency,
            ExchangeRate.quote_currency == rate_in.quote_currency,
            ExchangeRate.rate_date == rate_in.rate_date,
        )
        rate = (await db.execute(stmt)).scalar_one_or_none()
        if rate is None:
            rate = ExchangeRate(
                user_id=user_id,
                base_currency=rate_in.base_currency,
                quote_currency=rate_in.quote_currency,
                rate_date=rate_in.rate_date,
                rate=rate_in.rate,
                source=RateSource.MANUAL,
            )
            db.add(rate)
        else:
            rate.rate = rate_in.rate
        await db.commit()
        await db.refresh(rate)
        return rate

    @staticmethod
    async def delete_manual(
        db: AsyncSession, user_id: uuid.UUID, rate_id: uuid.UUID
    ) -> None:
        """Delete the manual rate `rate_id` of `user_id`.

        Raises:
            NotFoundException: if it does not exist or belongs to another user.
        """
        stmt = select(ExchangeRate).where(
            ExchangeRate.id == rate_id, ExchangeRate.user_id == user_id
        )
        rate = (await db.execute(stmt)).scalar_one_or_none()
        if rate is None:
            raise NotFoundException("Exchange rate not found")
        await db.delete(rate)
        await db.commit()


exchange_rate_service = ExchangeRateService()


async def user_currencies(db: AsyncSession, user_id: uuid.UUID) -> set[str]:
    """Currencies of all the user's accounts, archived ones included."""
    from src.modules.accounts.models import Account

    stmt = select(Account.currency).where(Account.user_id == user_id).distinct()
    return set((await db.execute(stmt)).scalars())
