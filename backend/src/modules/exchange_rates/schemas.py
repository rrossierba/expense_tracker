"""Request and response schemas of the exchange rates."""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator

from src.modules.exchange_rates.models import RateSource


def _currency(value: str) -> str:
    """Normalize a currency code to upper case.

    Raises:
        ValueError: if it is not three ASCII letters.
    """
    code = value.upper()
    if not (len(code) == 3 and code.isascii() and code.isalpha()):
        raise ValueError("Currency must be an ISO 4217 code such as EUR or USD")
    return code


CurrencyCode = Annotated[str, AfterValidator(_currency)]


class ManualRateCreate(BaseModel):
    """1 `base_currency` = `rate` `quote_currency`, valid from `rate_date`."""

    base_currency: str = Field(min_length=3, max_length=3)
    quote_currency: str = Field(min_length=3, max_length=3)
    rate: Decimal = Field(gt=0, max_digits=20, decimal_places=10)
    rate_date: date

    _base = field_validator("base_currency")(_currency)
    _quote = field_validator("quote_currency")(_currency)

    @model_validator(mode="after")
    def different_currencies(self) -> "ManualRateCreate":
        """Refuse a rate between a currency and itself.

        Raises:
            ValueError: if both currencies are the same.
        """
        if self.base_currency == self.quote_currency:
            raise ValueError("base_currency and quote_currency must be different")
        return self


class ExchangeRateResponse(BaseModel):
    """A stored exchange rate (ECB or manual)."""

    id: uuid.UUID
    base_currency: str
    quote_currency: str
    rate: Decimal
    rate_date: date
    source: RateSource

    model_config = ConfigDict(from_attributes=True)


class ConversionRateResponse(BaseModel):
    """Rate used today to convert `currency` into the user's base currency."""

    currency: str
    base_currency: str
    rate: Decimal | None = Field(
        description="1 `currency` = `rate` base currency; null if no rate is known"
    )
    rate_date: date | None
    source: RateSource | None


class PairRateResponse(BaseModel):
    """Rate between two currencies on a day: 1 `base_currency` = `rate` `quote_currency`."""

    base_currency: str
    quote_currency: str
    rate: Decimal | None = Field(description="Null if no rate is known for the pair")
    rate_date: date | None
    source: RateSource | None
