"""Which new passwords are accepted, at registration and password change.

The length limits are in the schemas (8 to 128 characters). On top of them a
password is refused when it is one of the passwords most found in breaches
(data/common_passwords.txt, see its header for the source), compared without
regard to case, or when it is the account's email address. These are the
first guesses of any attack: the rate limits slow an attacker down, but would
not stop one that tries "password1" on many accounts.

The check is local: no password, or part of its hash, leaves the server.
"""

from functools import cache
from pathlib import Path

from src.core.exceptions import BadRequestException

MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128

_COMMON_PASSWORDS_FILE = Path(__file__).parent / "data" / "common_passwords.txt"


@cache
def _common_passwords() -> frozenset[str]:
    with _COMMON_PASSWORDS_FILE.open(encoding="utf-8") as lines:
        return frozenset(
            line.rstrip("\n") for line in lines if line.strip() and not line.startswith("#")
        )


def is_common_password(password: str) -> bool:
    return password.casefold() in _common_passwords()


def check_new_password(password: str, email: str) -> None:
    """Raise a 400 error if the password cannot be used."""
    if password.casefold() == email.strip().casefold():
        raise BadRequestException("The password cannot be the email address")
    if is_common_password(password):
        raise BadRequestException("This password is too common, choose another one")
