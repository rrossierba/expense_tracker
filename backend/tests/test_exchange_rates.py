"""ECB XML parsing and the conversion rules of `RateBook`."""

from datetime import date
from decimal import Decimal

import pytest
from defusedxml import EntitiesForbidden

from src.modules.exchange_rates.models import ExchangeRate, RateSource
from src.modules.exchange_rates.service import MoneyTotal, RateBook, parse_ecb_xml

ECB_SAMPLE = b"""<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01"
    xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <gesmes:subject>Reference rates</gesmes:subject>
  <Cube>
    <Cube time="2026-12-18">
      <Cube currency="USD" rate="1.1000"/>
      <Cube currency="GBP" rate="0.8500"/>
    </Cube>
    <Cube time="2026-12-17">
      <Cube currency="USD" rate="1.0000"/>
    </Cube>
  </Cube>
</gesmes:Envelope>"""


def _ecb(currency: str, rate: str, on: date) -> ExchangeRate:
    return ExchangeRate(
        base_currency="EUR",
        quote_currency=currency,
        rate=Decimal(rate),
        rate_date=on,
        source=RateSource.ECB,
    )


def _manual(base: str, quote: str, rate: str, on: date) -> ExchangeRate:
    return ExchangeRate(
        base_currency=base,
        quote_currency=quote,
        rate=Decimal(rate),
        rate_date=on,
        source=RateSource.MANUAL,
    )


def test_parse_ecb_xml() -> None:
    rates = parse_ecb_xml(ECB_SAMPLE)
    assert (date(2026, 12, 18), "USD", Decimal("1.1000")) in rates
    assert (date(2026, 12, 17), "USD", Decimal("1.0000")) in rates
    assert len(rates) == 3


def test_parse_ecb_xml_rejects_entity_expansion() -> None:
    bomb = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>'
    with pytest.raises(EntitiesForbidden):
        parse_ecb_xml(bomb)


def test_ecb_rates_are_crossed_through_eur() -> None:
    book = RateBook(
        [_ecb("USD", "1.10", date(2026, 12, 18)), _ecb("GBP", "0.85", date(2026, 12, 18))]
    )
    on = date(2026, 12, 19)
    assert book.convert(Decimal("110.00"), "USD", "EUR", on) == Decimal("100.00")
    assert book.convert(Decimal("100.00"), "EUR", "USD", on) == Decimal("110.00")
    assert book.convert(Decimal("110.00"), "USD", "GBP", on) == Decimal("85.00")


def test_latest_rate_not_after_the_date_is_used() -> None:
    book = RateBook(
        [_ecb("USD", "1.00", date(2026, 12, 17)), _ecb("USD", "1.10", date(2026, 12, 18))]
    )
    assert book.convert(Decimal("10"), "EUR", "USD", date(2026, 12, 17)) == Decimal("10.00")
    assert book.convert(Decimal("10"), "EUR", "USD", date(2026, 12, 25)) == Decimal("11.00")
    # Before the first known rate: the earliest one
    assert book.convert(Decimal("10"), "EUR", "USD", date(2026, 1, 1)) == Decimal("10.00")


def test_manual_rates_win_and_work_inverted() -> None:
    book = RateBook(
        [_ecb("USD", "1.10", date(2026, 12, 18)), _manual("USD", "EUR", "0.80", date(2026, 12, 1))]
    )
    on = date(2026, 12, 19)
    assert book.convert(Decimal("100"), "USD", "EUR", on) == Decimal("80.00")
    assert book.convert(Decimal("80"), "EUR", "USD", on) == Decimal("100.00")


def test_manual_rate_applies_from_its_date() -> None:
    """Before it, the ECB rate of the day; the manual one only if there is none."""
    book = RateBook(
        [
            _ecb("USD", "1.25", date(2026, 1, 2)),
            _manual("USD", "EUR", "0.50", date(2026, 6, 1)),
            _manual("XYZ", "EUR", "3.00", date(2026, 6, 1)),
            _manual("XYZ", "EUR", "4.00", date(2026, 7, 1)),
        ]
    )
    amount = Decimal("100")
    assert book.convert(amount, "USD", "EUR", date(2026, 5, 31)) == Decimal("80.00")
    assert book.convert(amount, "USD", "EUR", date(2026, 6, 1)) == Decimal("50.00")
    # Both later than the day: the manual one
    assert book.convert(amount, "USD", "EUR", date(2026, 1, 1)) == Decimal("50.00")
    assert book.convert(amount, "XYZ", "EUR", date(2026, 1, 1)) == Decimal("300.00")


def test_total_is_rounded_only_at_the_end() -> None:
    book = RateBook([_manual("USD", "EUR", "0.9", date(2026, 1, 1))])
    total = MoneyTotal(book, "EUR")
    for day in (1, 2):
        # 0.045 EUR
        assert total.add(Decimal("0.05"), "USD", date(2026, 1, day)) == Decimal("0.04")
    assert total.total == Decimal("0.09")


def test_unknown_currency_is_reported_not_added() -> None:
    on = date(2026, 12, 19)
    total = MoneyTotal(RateBook([]), "EUR")
    total.add(Decimal("10.00"), "EUR", on)
    assert total.add(Decimal("5.00"), "CHF", on) is None
    assert total.total == Decimal("10.00")
    assert total.unconverted == {"CHF"}
