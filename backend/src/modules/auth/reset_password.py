"""Command to set a new password for a user who forgot it.

    python -m src.modules.auth.reset_password user@example.com

The app sends no email, so whoever runs the server does it. The password is
asked twice and never shown or logged. The sessions of the user are closed;
two-factor authentication, if enabled, is still required.
"""

import argparse
import asyncio
import getpass
import sys

from fastapi import HTTPException

# Every model, or the relationships between them cannot be resolved
from src import main  # noqa: F401
from src.core.database import async_session_maker, engine
from src.modules.auth.service import auth_service


async def _reset(email: str, password: str) -> None:
    try:
        async with async_session_maker() as db:
            await auth_service.reset_password(db, email, password)
    finally:
        await engine.dispose()


def run() -> int:
    """Ask for the new password and save it; return the exit status."""
    parser = argparse.ArgumentParser(description="Set a new password for a user.")
    parser.add_argument("email")
    email = parser.parse_args().email
    password = getpass.getpass("New password: ")
    if password != getpass.getpass("Repeat it: "):
        print("The two passwords do not match", file=sys.stderr)
        return 1
    try:
        asyncio.run(_reset(email, password))
    except HTTPException as error:
        print(error.detail, file=sys.stderr)
        return 1
    print("Password changed. The open sessions of the user are closed.")
    return 0


if __name__ == "__main__":
    sys.exit(run())
