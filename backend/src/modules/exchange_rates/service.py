"""Exchange rates: ECB reference rates plus per-user manual rates.

Conversion rules (see RateBook.rate), for the rates of a given day:
1. A manual rate of the user for the pair, direct or inverse, applies from its
   date on, until a more recent one.
2. Before that, the ECB rates are crossed through EUR: the latest ones on or
   before the day, since none are published on weekends and holidays.
3. If all known rates are later, the earliest one is used, manual ones first.
When no rate is known at all the conversion returns None and callers report the
currency as unconverted instead of adding amounts in different currencies.
"""

import asyncio
import bisect
import logging
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation

import httpx
from defusedxml import ElementTree
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import NotFoundException
from src.modules.exchange_rates.models import ExchangeRate, RateSource
from src.modules.exchange_rates.schemas import ManualRateCreate, PairRateResponse

logger = logging.getLogger(__name__)

ECB_RECENT_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml"
ECB_HISTORY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml"
ECB_RECENT_DAYS = 80  # days surely covered by the recent file, with some margin
# The history starts on 1999-01-04: a later first day means it is not stored yet
ECB_HISTORY_STORED_BEFORE = date(2000, 1, 1)
ECB_UPDATE_INTERVAL_SECONDS = 6 * 60 * 60  # the ECB publishes once a day, ~16:00 CET
CENT = Decimal("0.01")
RATE_STEP = Decimal("0.0000000001")  # decimals of the rates stored and accepted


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
        manual: AppliedRate | None = None
        candidates = []
        if direct and (found := direct.at(on)):
            candidates.append((found[1], found[0]))
        if inverse and (found := inverse.at(on)):
            candidates.append((found[1], Decimal(1) / found[0]))
        if candidates:
            # Prefer the most recent manual rate not after `on`
            in_force = [c for c in candidates if c[0] <= on]
            if in_force:
                rate_date, rate = max(in_force, key=lambda c: c[0])
            else:
                rate_date, rate = min(candidates, key=lambda c: c[0])
            manual = AppliedRate(rate, rate_date, RateSource.MANUAL)
            if in_force:
                return manual

        source_eur = self._per_eur(source, on)
        target_eur = self._per_eur(target, on)
        if source_eur is None or target_eur is None:
            return manual
        dates = [d for d in (source_eur[1], target_eur[1]) if d is not None]
        if manual and any(d > on for d in dates):
            return manual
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

    def __init__(self, book: RateBook, target: str) -> None:
        self.book = book
        self.target = target
        self.unconverted: set[str] = set()
        self._sum = Decimal(0)

    @property
    def total(self) -> Decimal:
        """The sum, rounded to cents only here: it does not depend on how the
        amounts were grouped, so different views show the same total."""
        return self._sum.quantize(CENT)

    def add(self, amount: Decimal, currency: str, on: date) -> Decimal | None:
        """Add `amount` in `currency` to the total, at the rate of the day `on`.

        Returns:
            The converted amount rounded to cents, or None if it could not be
            converted: the currency is then recorded in `unconverted` and the
            total is unchanged.
        """
        applied = self.book.rate(currency, self.target, on)
        if applied is None:
            self.unconverted.add(currency)
            return None
        converted = amount * applied.rate
        self._sum += converted
        return converted.quantize(CENT)


async def load_rate_book(
    db: AsyncSession,
    user_id: uuid.UUID,
    currencies: set[str],
    since: date | None = None,
) -> RateBook:
    """The rates needed to convert between `currencies` for one user, on any day
    from `since` (default and at most today) on.

    Older ECB rates are not loaded: the history has thousands for each currency.
    """
    wanted = {c.upper() for c in currencies}
    if len(wanted) <= 1:
        return RateBook([])
    today = datetime.now(UTC).date()
    since = min(since, today) if since else today
    is_ecb = (
        ExchangeRate.user_id.is_(None)
        & (ExchangeRate.source == RateSource.ECB)
        & (ExchangeRate.base_currency == "EUR")
        & ExchangeRate.quote_currency.in_(wanted)
    )
    # The rate in force on `since` can be from an earlier day
    first = (
        select(
            ExchangeRate.quote_currency.label("currency"),
            func.max(ExchangeRate.rate_date).label("day"),
        )
        .where(is_ecb, ExchangeRate.rate_date <= since)
        .group_by(ExchangeRate.quote_currency)
        .subquery()
    )
    stmt = (
        select(ExchangeRate)
        .outerjoin(first, first.c.currency == ExchangeRate.quote_currency)
        .where(
            (ExchangeRate.user_id == user_id)
            | (is_ecb & (ExchangeRate.rate_date >= func.coalesce(first.c.day, since)))
        )
        .order_by(ExchangeRate.rate_date)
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
    """Download the ECB rates that are missing.

    Usually the last 90 days, which also fills the days when the app was off.
    The whole history (since 1999) if it is not stored yet, or if the app was
    off for longer than that.
    """
    oldest, newest = (
        await db.execute(
            select(
                func.min(ExchangeRate.rate_date), func.max(ExchangeRate.rate_date)
            ).where(ExchangeRate.source == RateSource.ECB)
        )
    ).one()
    recent_start = datetime.now(UTC).date() - timedelta(days=ECB_RECENT_DAYS)
    has_history = oldest is not None and oldest < ECB_HISTORY_STORED_BEFORE
    url = ECB_RECENT_URL if has_history and newest >= recent_start else ECB_HISTORY_URL
    response = await client.get(url, timeout=30)
    response.raise_for_status()
    # In a thread: the whole history takes long enough to delay the requests
    rates = await asyncio.to_thread(parse_ecb_xml, response.content)
    return await store_ecb_rates(db, rates)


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


    @staticmethod
    async def get_pair_rate(
        db: AsyncSession, user_id: uuid.UUID, base: str, quote: str, on: date
    ) -> PairRateResponse:
        """The rate that converts `base` into `quote` on the day `on`, for `user_id`.

        It has the decimals accepted for a transfer; rate, date and source are
        null when no rate is known.
        """
        book = await load_rate_book(db, user_id, {base, quote}, since=on)
        applied = book.rate(base, quote, on)
        rate = applied.rate.quantize(RATE_STEP) if applied else None
        if applied is None or not rate:  # unknown, or too small to be used
            return PairRateResponse(
                base_currency=base, quote_currency=quote, rate=None, rate_date=None, source=None
            )
        return PairRateResponse(
            base_currency=base,
            quote_currency=quote,
            rate=rate,
            rate_date=applied.rate_date,
            source=applied.source,
        )


exchange_rate_service = ExchangeRateService()


async def user_currencies(db: AsyncSession, user_id: uuid.UUID) -> set[str]:
    """Currencies of all the user's accounts, archived ones included."""
    from src.modules.accounts.models import Account

    stmt = select(Account.currency).where(Account.user_id == user_id).distinct()
    return set((await db.execute(stmt)).scalars())
