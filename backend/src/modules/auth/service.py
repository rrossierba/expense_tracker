"""Users and login sessions.

A session is an access token plus a refresh token that is rotated at
every use and stored, so it can be revoked (see `RefreshToken`).
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple

import jwt
from sqlalchemy import delete, exists, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.exceptions import (
    BadRequestException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
    UnauthorizedException,
)
from src.core.password_policy import (
    MAX_PASSWORD_LENGTH,
    MIN_PASSWORD_LENGTH,
    check_new_password,
)
from src.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_password_hash,
    verify_password,
)
from src.core.security_log import email_hash, log_security_event
from src.modules.auth.models import RefreshToken, User
from src.modules.auth.schemas import PasswordChange, UserCreate, UserUpdate
from src.modules.auth.two_factor import lock_user_sessions, two_factor_service
from src.modules.budgets.service import convert_planned_amounts

logger = logging.getLogger(__name__)

# Expired refresh tokens are kept this long before being deleted. They are
# useless once expired (the JWT itself is refused), the margin only absorbs
# clock differences.
EXPIRED_REFRESH_TOKEN_RETENTION = timedelta(days=1)
REFRESH_TOKEN_CLEANUP_INTERVAL_SECONDS = 24 * 3600

# Verified when the email does not exist, so a failed login takes the same time
# whether or not the account exists (no user enumeration by timing).
_DUMMY_PASSWORD_HASH = get_password_hash("dummy-password-for-constant-time-login")


class SessionTokens(NamedTuple):
    """Tokens of a login session, ready to be set as cookies."""

    access_token: str
    refresh_token: str
    family_id: str


class AuthService:
    """Registration, login and the lifecycle of login sessions."""

    @staticmethod
    async def get_by_email(db: AsyncSession, email: str) -> User | None:
        """Return the user with this email (case-insensitive), or None."""
        stmt = select(User).where(User.email == email.lower())
        result = await db.execute(stmt)
        return result.scalar_one_or_none()

    @staticmethod
    async def get_by_id(db: AsyncSession, user_id: uuid.UUID) -> User | None:
        """Return the user with this id, or None."""
        stmt = select(User).where(User.id == user_id)
        result = await db.execute(stmt)
        return result.scalar_one_or_none()

    @staticmethod
    async def get_with_session_state(
        db: AsyncSession, user_id: uuid.UUID, family_id: uuid.UUID
    ) -> tuple[User | None, bool]:
        """The user and whether its login session is still open, in one query.

        A session is open while one of its refresh tokens is not revoked:
        logout, reuse of a rotated token and the 2FA changes revoke them all,
        so access tokens of that session stop working at once.
        """
        session_open = (
            exists()
            .where(
                RefreshToken.family_id == family_id,
                RefreshToken.user_id == user_id,
                RefreshToken.revoked_at.is_(None),
            )
            .label("session_open")
        )
        row = (
            await db.execute(select(User, session_open).where(User.id == user_id))
        ).one_or_none()
        if row is None:
            return None, False
        return row[0], bool(row[1])

    @classmethod
    async def register_user(cls, db: AsyncSession, user_in: UserCreate) -> User:
        """Create a user with a hashed password and log the registration.

        Raises:
            ConflictException: if the email is already registered.
        """
        existing_user = await cls.get_by_email(db, user_in.email)
        if existing_user:
            raise ConflictException("An account with this email already exists")
        check_new_password(user_in.password, user_in.email)

        user = User(
            email=user_in.email.lower(),
            password_hash=get_password_hash(user_in.password),
            base_currency=user_in.base_currency.upper(),
            timezone=user_in.timezone,
            language=user_in.language,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        log_security_event("user_registered", user_id=user.id)
        return user

    @staticmethod
    async def update_profile(db: AsyncSession, user: User, user_in: UserUpdate) -> User:
        """Apply the preferences set in `user_in` to `user` and save them.

        A new base currency also converts the budgets and savings goals.

        Raises:
            BadRequestException: if they cannot be converted; nothing is changed.
        """
        changes = user_in.model_dump(exclude_unset=True, exclude_none=True)
        if "base_currency" in changes:
            # Locked and read again: a repeated request must not convert twice
            await db.refresh(user, with_for_update=True)
            if changes["base_currency"] != user.base_currency:
                await convert_planned_amounts(
                    db, user.id, user.base_currency, changes["base_currency"]
                )
        for field, value in changes.items():
            setattr(user, field, value)
        await db.commit()
        await db.refresh(user)
        return user

    @staticmethod
    async def change_password(
        db: AsyncSession,
        user: User,
        password_in: PasswordChange,
        current_family: str | None,
    ) -> None:
        """Replace the password and log out every other session of the user."""
        await two_factor_service.confirm_identity(
            db, user, password_in.current_password, password_in.code
        )
        if password_in.new_password == password_in.current_password:
            raise BadRequestException("The new password must be different from the current one")
        check_new_password(password_in.new_password, user.email)

        user.password_hash = get_password_hash(password_in.new_password)
        await two_factor_service.revoke_other_sessions(
            db, user, keep_family=current_family, reason="password_change"
        )
        await db.commit()
        log_security_event("password_changed", user_id=user.id, level=logging.WARNING)

    @classmethod
    async def reset_password(cls, db: AsyncSession, email: str, new_password: str) -> None:
        """Replace a forgotten password and log out every session of the user.

        For whoever runs the server (see reset_password.py), never for the API:
        it does not ask for the current password. Two-factor authentication
        stays as it is.

        Raises:
            NotFoundException: if no account has this email.
            BadRequestException: if the new password cannot be used.
        """
        user = await cls.get_by_email(db, email)
        if user is None:
            raise NotFoundException("No account with this email")
        if not MIN_PASSWORD_LENGTH <= len(new_password) <= MAX_PASSWORD_LENGTH:
            raise BadRequestException(
                f"The password must have {MIN_PASSWORD_LENGTH} to {MAX_PASSWORD_LENGTH} characters"
            )
        check_new_password(new_password, user.email)

        user.password_hash = get_password_hash(new_password)
        await two_factor_service.revoke_other_sessions(
            db, user, keep_family=None, reason="password_reset"
        )
        await db.commit()
        log_security_event("password_reset", user_id=user.id, level=logging.WARNING)

    @staticmethod
    async def delete_account(
        db: AsyncSession, user: User, password: str, code: str | None
    ) -> None:
        """Delete `user` for good, after confirming their identity.

        Every table with data of a user references it with ON DELETE CASCADE,
        so the database deletes it all in the same transaction.
        """
        await two_factor_service.confirm_identity(db, user, password, code)
        user_id = user.id
        # Save the use of the code now: after the deletion its row is gone
        await db.flush()
        await db.execute(delete(User).where(User.id == user_id))
        await db.commit()
        log_security_event("account_deleted", user_id=user_id, level=logging.WARNING)

    @classmethod
    async def authenticate_user(
        cls, db: AsyncSession, email: str, password: str
    ) -> User:
        """Return the user if email and password match.

        Unknown emails and wrong passwords get the same error and take the same
        time, so they do not reveal which accounts exist. Failures are logged.

        Raises:
            UnauthorizedException: if the email or the password is wrong.
            ForbiddenException: if the account is inactive.
        """
        user = await cls.get_by_email(db, email)
        if not user:
            verify_password(password, _DUMMY_PASSWORD_HASH)
            log_security_event(
                "login_failed",
                level=logging.WARNING,
                reason="unknown_email",
                email_hash=email_hash(email),
            )
            raise UnauthorizedException("Invalid email or password")
        if not verify_password(password, user.password_hash):
            log_security_event(
                "login_failed", user_id=user.id, level=logging.WARNING, reason="wrong_password"
            )
            raise UnauthorizedException("Invalid email or password")

        if not user.is_active:
            log_security_event(
                "login_failed", user_id=user.id, level=logging.WARNING, reason="inactive_account"
            )
            raise ForbiddenException("Account is currently inactive")

        return user

    # --------------------------------------------------------------------------
    # Sessions: access token + rotating, revocable refresh token
    # --------------------------------------------------------------------------
    @staticmethod
    async def _issue_tokens(
        db: AsyncSession, user_id: uuid.UUID, family_id: uuid.UUID
    ) -> SessionTokens:
        """Create an access and refresh token pair in the session `family_id`.

        The refresh token is added to the database session; the caller commits.
        """
        jti = uuid.uuid4()
        db.add(
            RefreshToken(
                id=jti,
                user_id=user_id,
                family_id=family_id,
                expires_at=datetime.now(UTC)
                + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            )
        )
        return SessionTokens(
            access_token=create_access_token(
                subject=str(user_id), family_id=str(family_id)
            ),
            refresh_token=create_refresh_token(
                subject=str(user_id), jti=str(jti), family_id=str(family_id)
            ),
            family_id=str(family_id),
        )

    @staticmethod
    async def _revoke_family(
        db: AsyncSession, family_id: uuid.UUID, reason: str
    ) -> None:
        """Mark every unrevoked refresh token of a session as revoked for `reason`.

        The caller commits.
        """
        await db.execute(
            update(RefreshToken)
            .where(
                RefreshToken.family_id == family_id,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=datetime.now(UTC), revoked_reason=reason)
        )

    @staticmethod
    async def _is_family_open(db: AsyncSession, family_id: uuid.UUID) -> bool:
        """True while the session has a refresh token that is not revoked."""
        stmt = select(
            exists().where(
                RefreshToken.family_id == family_id,
                RefreshToken.revoked_at.is_(None),
            )
        )
        return bool(await db.scalar(stmt))

    @staticmethod
    def _decode_refresh_token(refresh_token: str) -> dict[str, Any]:
        """Return the claims of a valid refresh token.

        Raises:
            UnauthorizedException: if the token is invalid, expired or not a
                refresh token.
        """
        try:
            payload = decode_token(refresh_token)
        except jwt.PyJWTError:
            raise UnauthorizedException("Invalid or expired refresh token") from None

        if payload.get("type") != "refresh":
            raise UnauthorizedException("Invalid token type")
        return payload

    @classmethod
    async def start_session(cls, db: AsyncSession, user: User) -> SessionTokens:
        """Issue the first token pair of a new login session."""
        tokens = await cls._issue_tokens(db, user.id, family_id=uuid.uuid4())
        await db.commit()
        return tokens

    @classmethod
    async def rotate_refresh_token(
        cls, db: AsyncSession, refresh_token: str
    ) -> SessionTokens:
        """Exchange a refresh token for a new pair; the old one stops working.

        Reusing a token that was already rotated means it was copied: the whole
        session is revoked, so neither the attacker nor the user can continue
        without logging in again.
        """
        payload = cls._decode_refresh_token(refresh_token)
        try:
            jti = uuid.UUID(payload["jti"])
            user_id = uuid.UUID(payload["sub"])
        except (KeyError, TypeError, ValueError):
            raise UnauthorizedException("Invalid refresh token") from None

        await lock_user_sessions(db, user_id)
        stored = await db.get(RefreshToken, jti)
        if stored is None or stored.user_id != user_id:
            raise UnauthorizedException("Invalid refresh token") from None

        now = datetime.now(UTC)
        if stored.revoked_at is not None:
            grace = timedelta(seconds=settings.REFRESH_TOKEN_REUSE_GRACE_SECONDS)
            if (
                stored.revoked_reason == "rotated"
                and now - stored.revoked_at <= grace
                and await cls._is_family_open(db, stored.family_id)
            ):
                # Concurrent refresh (e.g. two tabs): allow it within the grace
                # period, unless the session was closed in the meantime
                tokens = await cls._issue_tokens(db, user_id, stored.family_id)
                await db.commit()
                return tokens
            await cls._revoke_family(db, stored.family_id, reason="reuse")
            await db.commit()
            # reason "rotated": a token already exchanged was used again, so it was
            # copied (likely theft). Other reasons: a token of a session already
            # closed (logout, 2FA change), e.g. from a tab left open.
            log_security_event(
                "refresh_token_reused",
                user_id=user_id,
                level=logging.WARNING if stored.revoked_reason == "rotated" else logging.INFO,
                family_id=stored.family_id,
                reason=stored.revoked_reason,
            )
            raise UnauthorizedException("Refresh token has been revoked")

        if stored.expires_at <= now:
            raise UnauthorizedException("Invalid or expired refresh token") from None

        user = await cls.get_by_id(db, user_id)
        if not user or not user.is_active:
            raise UnauthorizedException("User not found or inactive")

        stored.revoked_at = now
        stored.revoked_reason = "rotated"
        tokens = await cls._issue_tokens(db, user_id, stored.family_id)
        await db.commit()
        return tokens

    @classmethod
    async def end_session(cls, db: AsyncSession, refresh_token: str | None) -> None:
        """Revoke every refresh token of the session (logout)."""
        if not refresh_token:
            return
        try:
            payload = cls._decode_refresh_token(refresh_token)
            family_id = uuid.UUID(payload["fam"])
            user_id = uuid.UUID(payload["sub"])
        except (UnauthorizedException, KeyError, TypeError, ValueError):
            return  # nothing valid to revoke: the cookies are cleared anyway
        await lock_user_sessions(db, user_id)
        await cls._revoke_family(db, family_id, reason="logout")
        await db.commit()
        log_security_event("logout", user_id=user_id, family_id=family_id)


auth_service = AuthService()


async def purge_expired_refresh_tokens(db: AsyncSession, now: datetime | None = None) -> int:
    """Delete refresh tokens that expired more than a day ago; return how many.

    A stored token is needed only while it could still be presented, to detect
    the reuse of a rotated token. After it expires, decoding the JWT already
    fails, so the row has no use left.
    """
    cutoff = (now or datetime.now(UTC)) - EXPIRED_REFRESH_TOKEN_RETENTION
    result = await db.execute(delete(RefreshToken).where(RefreshToken.expires_at < cutoff))
    await db.commit()
    return int(getattr(result, "rowcount", 0) or 0)


async def run_refresh_token_cleanup() -> None:
    """Background task: purge expired refresh tokens now and once a day."""
    from src.core.database import async_session_maker

    while True:
        try:
            async with async_session_maker() as db:
                deleted = await purge_expired_refresh_tokens(db)
            if deleted:
                logger.info("Deleted %d expired refresh tokens", deleted)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Could not delete expired refresh tokens")
        await asyncio.sleep(REFRESH_TOKEN_CLEANUP_INTERVAL_SECONDS)
