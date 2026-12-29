"""API routes of the Excel export and import (`/accounts/{account_id}/transactions`)."""

import uuid
from typing import Any

from fastapi import APIRouter, Request, Response, status

from src.core.dependencies import CurrentUser, DBSession
from src.core.exceptions import AppException
from src.modules.transaction_files.schemas import (
    ImportPreview,
    ImportResult,
    TransactionImport,
)
from src.modules.transaction_files.service import transaction_file_service
from src.modules.transaction_files.texts import FileTexts, file_texts
from src.modules.transaction_files.workbook import MAX_FILE_BYTES, XLSX_MEDIA_TYPE

router = APIRouter(prefix="/accounts/{account_id}/transactions", tags=["Excel files"])

_XLSX_CONTENT: dict[str, Any] = {
    XLSX_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}
}


def _xlsx_response(content: bytes, filename: str) -> Response:
    """A file to download, never kept in the caches."""
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


async def _read_body(request: Request, texts: FileTexts) -> bytes:
    """The request body, refused as soon as it exceeds the size of a file.

    Raises:
        AppException: 413 if the body is too large.
    """
    content = bytearray()
    async for chunk in request.stream():
        content += chunk
        if len(content) > MAX_FILE_BYTES:
            raise AppException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=texts.file_over_size.format(size=MAX_FILE_BYTES // (1024 * 1024)),
            )
    return bytes(content)


@router.get(
    "/export",
    response_class=Response,
    responses={200: {"content": _XLSX_CONTENT}},
    summary="Export the transactions of an account to Excel",
)
async def export_transactions(
    account_id: uuid.UUID, current_user: CurrentUser, db: DBSession
) -> Response:
    """All the transactions of the account, transfers received included."""
    content = await transaction_file_service.export(db, current_user, account_id)
    return _xlsx_response(content, file_texts(current_user.language).export_file)


@router.get(
    "/import-template",
    response_class=Response,
    responses={200: {"content": _XLSX_CONTENT}},
    summary="Empty Excel file to fill in and import",
)
async def get_import_template(
    account_id: uuid.UUID, current_user: CurrentUser, db: DBSession
) -> Response:
    """The columns of the import, with the user's categories and accounts as choices."""
    content = await transaction_file_service.template(db, current_user, account_id)
    return _xlsx_response(content, file_texts(current_user.language).template_file)


@router.post(
    "/import/preview",
    response_model=ImportPreview,
    openapi_extra={"requestBody": {"required": True, "content": _XLSX_CONTENT}},
    summary="Read an Excel file without recording anything",
)
async def preview_import(
    account_id: uuid.UUID, request: Request, current_user: CurrentUser, db: DBSession
) -> ImportPreview:
    """Rows of the file sent as the request body, with errors and probable duplicates.

    The body is the file itself and not a form: a form is read whole, whatever
    its size, before the user is authenticated.
    """
    content = await _read_body(request, file_texts(current_user.language))
    return await transaction_file_service.preview(db, current_user, account_id, content)


@router.post(
    "/import",
    response_model=ImportResult,
    status_code=status.HTTP_201_CREATED,
    summary="Record the transactions chosen from the preview",
)
async def import_transactions(
    account_id: uuid.UUID,
    import_in: TransactionImport,
    current_user: CurrentUser,
    db: DBSession,
) -> ImportResult:
    """Record all the transactions sent, or none if one is not valid.

    Accounts, category and exchange rate follow the same rules as a single
    transaction. Duplicates are not checked again.
    """
    created = await transaction_file_service.import_transactions(
        db, current_user.id, account_id, import_in.transactions
    )
    return ImportResult(created=created)
