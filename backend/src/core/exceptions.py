"""HTTP exceptions raised by the services and turned by FastAPI into JSON
error responses (`{"detail": ...}`).
"""

from typing import Any

from fastapi import HTTPException, status


class AppException(HTTPException):
    """Base class of the application's HTTP errors."""

    def __init__(
        self,
        status_code: int,
        detail: Any = None,
        headers: dict[str, str] | None = None,
    ):
        super().__init__(status_code=status_code, detail=detail, headers=headers)


class BadRequestException(AppException):
    """400: the request is invalid for the current state of the data."""

    def __init__(self, detail: str = "Bad request"):
        super().__init__(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


class UnauthorizedException(AppException):
    """401: missing or invalid credentials.

    Carries `WWW-Authenticate: Bearer` as required for this status.
    """

    def __init__(self, detail: str = "Could not validate credentials"):
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=detail,
            headers={"WWW-Authenticate": "Bearer"},
        )


class ForbiddenException(AppException):
    """403: authenticated, but not allowed to do this."""

    def __init__(self, detail: str = "Permission denied"):
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


class NotFoundException(AppException):
    """404: the resource does not exist or belongs to another user.

    Both cases get the same answer, so IDs of other users cannot be probed.
    """

    def __init__(self, detail: str = "Resource not found"):
        super().__init__(status_code=status.HTTP_404_NOT_FOUND, detail=detail)


class ConflictException(AppException):
    """409: the resource already exists (e.g. a duplicate email)."""

    def __init__(self, detail: str = "Resource already exists"):
        super().__init__(status_code=status.HTTP_409_CONFLICT, detail=detail)



class TooManyRequestsException(AppException):
    """429: rate limit exceeded.

    `retry_after` (seconds) is sent in the Retry-After header.
    """

    def __init__(self, retry_after: int, detail: str = "Too many attempts, try again later"):
        super().__init__(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
            headers={"Retry-After": str(retry_after)},
        )
