"""Base classes of the request schemas: refuse values the database cannot store."""

from typing import Annotated, Any, ClassVar

from pydantic import AfterValidator, BaseModel, ValidationInfo, field_validator


def refuse_nul(value: Any) -> Any:
    """Return `value` unchanged, unless it is text with a NUL character.

    PostgreSQL cannot store NUL in a text column.

    Raises:
        ValueError: if the text contains NUL.
    """
    if isinstance(value, str) and "\x00" in value:
        raise ValueError("The text cannot contain NUL characters")
    return value


# Text of a query parameter
QueryText = Annotated[str, AfterValidator(refuse_nul)]


class InputModel(BaseModel):
    """Base of the request bodies with free text."""

    @field_validator("*", mode="before")
    @classmethod
    def _refuse_nul(cls, value: Any) -> Any:
        return refuse_nul(value)


class PartialUpdate(InputModel):
    """Base of the partial updates: only the fields sent are changed.

    A field can be left out, but sent as null only if it is in
    `nullable_fields`. Fields are refused by default, so one missing from the
    list gives a 422 and not a database error.
    """

    nullable_fields: ClassVar[frozenset[str]] = frozenset()

    @field_validator("*", mode="after")
    @classmethod
    def _refuse_null(cls, value: Any, info: ValidationInfo) -> Any:
        # Not called for the fields left out: defaults are not validated
        if value is None and info.field_name not in cls.nullable_fields:
            raise ValueError("The field cannot be null")
        return value


class ConvertedTotals(BaseModel):
    """Amounts of a response are in `base_currency`. Amounts in
    `unconverted_currencies` had no known exchange rate and are left out."""

    base_currency: str
    unconverted_currencies: list[str] = []
