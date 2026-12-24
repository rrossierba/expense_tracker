"""Security events: one JSON line per event on the `src.security` logger.

Each line carries the event name, the user id when known and the client IP,
plus a few details. Only the fields in ALLOWED_DETAILS are accepted, and every
value must be a short scalar: passwords, codes, tokens and other secrets have
no field to go in, so they cannot end up in the logs by mistake. JSON encoding
also escapes newlines, so attacker-controlled values (an Origin header) cannot
forge extra log lines.

Emails of unknown accounts are logged as a keyed hash (`email_hash`): attempts
on the same address can be correlated without storing the address itself.
IP addresses are personal data: keep the logs only as long as needed.
"""

import hashlib
import hmac
import json
import logging
import uuid
from contextvars import ContextVar

from src.core.config import settings

logger = logging.getLogger("src.security")

# Set by a middleware for each request (see src/main.py)
client_ip_var: ContextVar[str | None] = ContextVar("client_ip", default=None)

ALLOWED_DETAILS = frozenset(
    {
        "email_hash",
        "factor",
        "family_id",
        "method",
        "origin",
        "path",
        "reason",
        "retry_after",
        "scope",
        "second_factor",
    }
)
_MAX_VALUE_LENGTH = 200

Detail = str | int | bool | uuid.UUID | None


def _pseudonym_key() -> bytes:
    """HMAC key of the `email_hash` pseudonyms."""
    # Separate key from the JWT signing key, derived from the same secret
    return hmac.new(
        settings.SECRET_KEY.encode(), b"expense-tracker-log-pseudonym-v1", hashlib.sha256
    ).digest()


def email_hash(email: str) -> str:
    """Stable pseudonym of an email address, for correlating log lines."""
    normalized = email.strip().lower().encode()
    return hmac.new(_pseudonym_key(), normalized, hashlib.sha256).hexdigest()[:16]


def _clean(value: Detail) -> str | int | bool | None:
    """Value as logged: scalars unchanged, other values as text cut to 200 chars."""
    if value is None or isinstance(value, bool | int):
        return value
    text = str(value)
    return text if len(text) <= _MAX_VALUE_LENGTH else text[:_MAX_VALUE_LENGTH] + "…"


def log_security_event(
    event: str,
    *,
    user_id: uuid.UUID | str | None = None,
    level: int = logging.INFO,
    **details: Detail,
) -> None:
    """Log a security event as one JSON line on the `src.security` logger.

    `user_id` and the client IP of the current request are added to the
    line; `details` must be fields of ALLOWED_DETAILS.

    Raises:
        ValueError: if a detail is not an allowed field.
    """
    unknown = set(details) - ALLOWED_DETAILS
    if unknown:
        # A programming error: refuse rather than risk logging a secret
        raise ValueError(f"Fields not allowed in security events: {sorted(unknown)}")
    record: dict[str, str | int | bool | None] = {
        "event": event,
        "user_id": str(user_id) if user_id is not None else None,
        "ip": client_ip_var.get(),
    }
    record.update({key: _clean(value) for key, value in details.items()})
    logger.log(level, "%s", json.dumps(record, ensure_ascii=False))
