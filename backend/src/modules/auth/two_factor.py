"""Two-factor authentication with time-based one-time passwords (TOTP, RFC 6238).

- The TOTP secret is stored encrypted with TOTP_ENCRYPTION_KEY (Fernet), a key
  separate from SECRET_KEY: reading the database is not enough to generate codes.
- A code is accepted once: the time step of the last accepted code is stored
  and older or equal steps are refused (no replay within the 30 s window).
- Recovery codes are random, shown once and stored only as Argon2 hashes; each
  works one time.
- Wrong passwords and codes count against a per-user rate limit.
"""

import hmac
import logging
import secrets
import time
import uuid
from datetime import UTC, datetime
from typing import NamedTuple

import pyotp
import segno
from cryptography.fernet import Fernet, InvalidToken
from fastapi import status
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.exceptions import AppException, BadRequestException, ConflictException
from src.core.rate_limit import failure_blocker
from src.core.security import get_password_hash, verify_password
from src.core.security_log import log_security_event
from src.modules.auth.models import RecoveryCode, RefreshToken, User

logger = logging.getLogger(__name__)

RECOVERY_CODE_COUNT = 10
RECOVERY_CODE_LENGTH = 10
# No 0/o, 1/l/i: easy to copy by hand
_RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
# Codes from the previous and next 30 s step are accepted (clock drift)
_TOTP_VALID_WINDOW = 1


class TwoFactorUnavailableException(AppException):
    """503: 2FA cannot be used because the encryption key is missing or changed."""

    def __init__(self, detail: str) -> None:
        super().__init__(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=detail)


class TwoFactorSetup(NamedTuple):
    """A new TOTP secret, with its otpauth URI and QR code."""

    secret: str
    otpauth_uri: str
    qr_code_svg: str


# ------------------------------------------------------------------------------
# Secret encryption
# ------------------------------------------------------------------------------
def _fernet() -> Fernet:
    """Fernet cipher of the TOTP secrets.

    Raises:
        TwoFactorUnavailableException: if TOTP_ENCRYPTION_KEY is not set.
    """
    key = settings.TOTP_ENCRYPTION_KEY
    if key is None:
        raise TwoFactorUnavailableException(
            "Two-factor authentication is not configured on this server"
        )
    return Fernet(key.get_secret_value().encode())


def _encrypt_secret(secret: str) -> str:
    """Encrypt a TOTP secret for storage."""
    return _fernet().encrypt(secret.encode()).decode()


def _decrypt_secret(encrypted: str) -> str:
    """Decrypt a stored TOTP secret.

    Raises:
        TwoFactorUnavailableException: if the key cannot decrypt it, e.g.
            because TOTP_ENCRYPTION_KEY was changed.
    """
    try:
        return _fernet().decrypt(encrypted.encode()).decode()
    except InvalidToken:
        logger.error("A TOTP secret cannot be decrypted: TOTP_ENCRYPTION_KEY has changed")
        raise TwoFactorUnavailableException(
            "Two-factor authentication is temporarily unavailable"
        ) from None


# ------------------------------------------------------------------------------
# Codes
# ------------------------------------------------------------------------------
def _normalize(code: str) -> str:
    """Code as compared: without spaces and dashes, in lower case."""
    return "".join(code.split()).replace("-", "").lower()


def _is_totp_code(code: str) -> bool:
    """True if a normalized code has the TOTP format (6 ASCII digits)."""
    # isdigit() alone also accepts other scripts, which compare_digest refuses
    return len(code) == 6 and code.isascii() and code.isdigit()


def _new_recovery_code() -> str:
    """A random recovery code in the form `xxxxx-xxxxx`."""
    raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(RECOVERY_CODE_LENGTH))
    return f"{raw[:5]}-{raw[5:]}"


def _qr_code_svg(uri: str) -> str:
    """The provisioning URI as an SVG QR code, in a data URI for an <img>."""
    return segno.make(uri, error="m").svg_data_uri(scale=5, border=2)


def _login_key(user: User) -> str:
    """Codes at login: anyone who knows the password can try them."""
    return f"2fa:user:{user.id}"


def _confirm_key(user: User) -> str:
    """Password and codes asked inside a session (password change, 2FA settings).

    Separate from the login: whoever stole only the password can block the
    second step of the login, but not stop the owner from changing it.
    """
    return f"confirm:user:{user.id}"


def _attempt(key: str) -> None:
    """Count a password or code attempt on `key` before verifying it.

    Raises:
        TooManyRequestsException: if `key` is blocked.
    """
    failure_blocker.attempt(
        key,
        limit=settings.TWO_FACTOR_MAX_FAILURES,
        first_block=settings.TWO_FACTOR_RATE_LIMIT_WINDOW_SECONDS,
        max_block=settings.TWO_FACTOR_MAX_BLOCK_SECONDS,
    )


async def lock_user_sessions(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Make refreshes and revocations of a user's sessions run one at a time.

    Without it, a refresh in progress could add a new token right after the
    revocation, which would not see it. The lock is on the user row and lasts
    until the caller commits or rolls back.
    """
    await db.execute(
        select(User.id).where(User.id == user_id).with_for_update(key_share=True)
    )


class TwoFactorService:
    """Setup, verification and removal of TOTP two-factor authentication."""

    @staticmethod
    def _verify_totp(user: User, secret: str, code: str) -> bool:
        """Accept a code once; remember its time step so it cannot be replayed."""
        totp = pyotp.TOTP(secret)
        current_step = int(time.time()) // totp.interval
        for step in range(current_step - _TOTP_VALID_WINDOW, current_step + _TOTP_VALID_WINDOW + 1):
            if user.two_factor_last_step is not None and step <= user.two_factor_last_step:
                continue
            if hmac.compare_digest(totp.generate_otp(step), code):
                user.two_factor_last_step = step
                return True
        return False

    @staticmethod
    async def _use_recovery_code(db: AsyncSession, user: User, code: str) -> bool:
        """Mark an unused recovery code of the user as used if `code` matches one.

        Returns:
            True if a code matched. The caller commits.
        """
        if len(code) != RECOVERY_CODE_LENGTH:
            return False
        result = await db.execute(
            select(RecoveryCode)
            .where(RecoveryCode.user_id == user.id, RecoveryCode.used_at.is_(None))
            .with_for_update()
        )
        for recovery_code in result.scalars():
            if verify_password(code, recovery_code.code_hash):
                recovery_code.used_at = datetime.now(UTC)
                return True
        return False

    @classmethod
    async def _check_code(
        cls, db: AsyncSession, user: User, code: str, allow_recovery: bool
    ) -> str | None:
        """The factor that matched ("totp" or "recovery_code"), or None."""
        if user.two_factor_secret is None:
            return None
        # Lock the user row: two requests with the same code cannot both pass
        await db.refresh(user, with_for_update=True)
        normalized = _normalize(code)
        if _is_totp_code(normalized):
            secret = _decrypt_secret(user.two_factor_secret)
            return "totp" if cls._verify_totp(user, secret, normalized) else None
        if allow_recovery and await cls._use_recovery_code(db, user, normalized):
            return "recovery_code"
        return None

    @classmethod
    async def verify_login_code(cls, db: AsyncSession, user: User, code: str) -> bool:
        """The second step of the login. The caller commits (see _verify_code)."""
        return await cls._verify_code(db, user, code, _login_key(user))

    @classmethod
    async def _verify_code(cls, db: AsyncSession, user: User, code: str, key: str) -> bool:
        """Check a TOTP or recovery code of a user with 2FA enabled, counting
        failures on `key`.

        The caller commits, so a used recovery code or TOTP step is saved.
        """
        if not user.two_factor_enabled:
            return False
        _attempt(key)
        factor = await cls._check_code(db, user, code, allow_recovery=True)
        if factor is not None:
            failure_blocker.reset(key)
            # A recovery code in use may mean a lost phone, or a stolen code sheet
            log_security_event(
                "two_factor_verified",
                user_id=user.id,
                level=logging.WARNING if factor == "recovery_code" else logging.INFO,
                factor=factor,
            )
            return True
        log_security_event("two_factor_failed", user_id=user.id, level=logging.WARNING)
        return False

    @classmethod
    def _require_password(cls, user: User, password: str) -> None:
        """Check the user's password, counting failures against the confirmation limit.

        Raises:
            TooManyRequestsException: if the user is blocked.
            BadRequestException: if the password is wrong.
        """
        # No await between check and count: parallel requests cannot slip through
        failure_blocker.check(_confirm_key(user))
        if not verify_password(password, user.password_hash):
            _attempt(_confirm_key(user))
            log_security_event(
                "password_confirmation_failed", user_id=user.id, level=logging.WARNING
            )
            raise BadRequestException("Incorrect password")

    @classmethod
    async def _require_password_and_code(
        cls, db: AsyncSession, user: User, password: str, code: str
    ) -> None:
        """Check password and second factor before a sensitive 2FA change.

        Raises:
            BadRequestException: if 2FA is not enabled, or the password or the
                code is wrong.
            TooManyRequestsException: if the user is rate limited.
        """
        if not user.two_factor_enabled:
            raise BadRequestException("Two-factor authentication is not enabled")
        cls._require_password(user, password)
        if not await cls._verify_code(db, user, code, _confirm_key(user)):
            raise BadRequestException("Invalid authentication code")

    @classmethod
    async def confirm_identity(
        cls, db: AsyncSession, user: User, password: str, code: str | None
    ) -> None:
        """For sensitive changes: the password, plus a code when 2FA is enabled.
        Failures of both count towards the same per-user limit."""
        cls._require_password(user, password)
        if not user.two_factor_enabled:
            failure_blocker.reset(_confirm_key(user))
            return
        if not code:
            raise BadRequestException("Authentication code required")
        if not await cls._verify_code(db, user, code, _confirm_key(user)):
            raise BadRequestException("Invalid authentication code")

    # --------------------------------------------------------------------------
    # Recovery codes and other sessions
    # --------------------------------------------------------------------------
    @staticmethod
    async def _replace_recovery_codes(db: AsyncSession, user: User) -> list[str]:
        """Delete the user's recovery codes and create new ones; the caller commits.

        Returns:
            The new codes in clear text: they are not stored and cannot be shown again.
        """
        await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
        codes = [_new_recovery_code() for _ in range(RECOVERY_CODE_COUNT)]
        for code in codes:
            db.add(RecoveryCode(user_id=user.id, code_hash=get_password_hash(_normalize(code))))
        return codes

    @staticmethod
    async def revoke_other_sessions(
        db: AsyncSession, user: User, keep_family: str | None, reason: str = "two_factor"
    ) -> None:
        """Log out every other session at once: once its refresh tokens are
        revoked, get_current_user refuses its access tokens too."""
        await lock_user_sessions(db, user.id)
        stmt = update(RefreshToken).where(
            RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)
        )
        if keep_family:
            try:
                stmt = stmt.where(RefreshToken.family_id != uuid.UUID(keep_family))
            except ValueError:
                pass
        await db.execute(
            stmt.values(revoked_at=datetime.now(UTC), revoked_reason=reason)
        )

    @staticmethod
    async def remaining_recovery_codes(db: AsyncSession, user: User) -> int:
        """Number of unused recovery codes of the user."""
        result = await db.execute(
            select(func.count())
            .select_from(RecoveryCode)
            .where(RecoveryCode.user_id == user.id, RecoveryCode.used_at.is_(None))
        )
        return int(result.scalar_one())

    # --------------------------------------------------------------------------
    # Enable, disable, regenerate
    # --------------------------------------------------------------------------
    @classmethod
    async def begin_setup(cls, db: AsyncSession, user: User, password: str) -> TwoFactorSetup:
        """Create a new secret; 2FA is enabled only after a code confirms it."""
        if user.two_factor_enabled:
            raise ConflictException("Two-factor authentication is already enabled")
        _fernet()  # fail early if the server has no encryption key
        cls._require_password(user, password)

        secret = pyotp.random_base32()
        user.two_factor_secret = _encrypt_secret(secret)
        user.two_factor_last_step = None
        await db.commit()

        uri = pyotp.TOTP(secret).provisioning_uri(
            name=user.email, issuer_name=settings.TOTP_ISSUER
        )
        return TwoFactorSetup(secret=secret, otpauth_uri=uri, qr_code_svg=_qr_code_svg(uri))

    @classmethod
    async def enable(
        cls, db: AsyncSession, user: User, code: str, current_family: str | None
    ) -> list[str]:
        """Confirm the setup with a TOTP code and enable 2FA.

        Recovery codes are generated and every other session of the user is
        logged out; the session `current_family` is kept.

        Returns:
            The recovery codes, in clear text for this one time.

        Raises:
            ConflictException: if 2FA is already enabled.
            BadRequestException: if setup was not started or the code is wrong.
            TooManyRequestsException: if the user is rate limited.
        """
        if user.two_factor_enabled:
            raise ConflictException("Two-factor authentication is already enabled")
        if user.two_factor_secret is None:
            raise BadRequestException("Start the two-factor setup first")

        _attempt(_confirm_key(user))
        if await cls._check_code(db, user, code, allow_recovery=False) is None:
            log_security_event(
                "two_factor_failed", user_id=user.id, level=logging.WARNING, reason="setup"
            )
            raise BadRequestException("Invalid authentication code")
        failure_blocker.reset(_confirm_key(user))

        user.two_factor_enabled_at = datetime.now(UTC)
        codes = await cls._replace_recovery_codes(db, user)
        await cls.revoke_other_sessions(db, user, keep_family=current_family)
        await db.commit()
        log_security_event("two_factor_enabled", user_id=user.id)
        return codes

    @classmethod
    async def disable(
        cls,
        db: AsyncSession,
        user: User,
        password: str,
        code: str,
        current_family: str | None,
    ) -> None:
        """Disable 2FA after checking password and code.

        The secret and the recovery codes are deleted and every other session
        of the user is logged out; the session `current_family` is kept.

        Raises:
            BadRequestException: if 2FA is not enabled, or the password or the
                code is wrong.
            TooManyRequestsException: if the user is rate limited.
        """
        await cls._require_password_and_code(db, user, password, code)
        user.two_factor_secret = None
        user.two_factor_enabled_at = None
        user.two_factor_last_step = None
        await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
        await cls.revoke_other_sessions(db, user, keep_family=current_family)
        await db.commit()
        log_security_event("two_factor_disabled", user_id=user.id, level=logging.WARNING)

    @classmethod
    async def regenerate_recovery_codes(
        cls, db: AsyncSession, user: User, password: str, code: str
    ) -> list[str]:
        """Replace the recovery codes after checking password and code.

        Returns:
            The new codes; the previous ones stop working.

        Raises:
            BadRequestException: if 2FA is not enabled, or the password or the
                code is wrong.
            TooManyRequestsException: if the user is rate limited.
        """
        await cls._require_password_and_code(db, user, password, code)
        codes = await cls._replace_recovery_codes(db, user)
        await db.commit()
        log_security_event("recovery_codes_regenerated", user_id=user.id)
        return codes


two_factor_service = TwoFactorService()
