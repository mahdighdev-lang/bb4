import sqlite3

from fastapi import APIRouter, Depends, Query, Request, Response

from bb4.api.deps import get_db
from bb4.api.schemas import FileHit, FolderGrant, FolderLink, FolderOut, ScanReport
from bb4.files import policy, scanner
from bb4.repositories import NotFoundError, file_search, folders
from bb4.repositories.search import MAX_QUERY_LENGTH

router = APIRouter(tags=["folders & files"])


def _data_dir(request: Request):
    return request.app.state.db_path.parent


@router.get("/folders", response_model=list[FolderOut])
def list_folders(db: sqlite3.Connection = Depends(get_db)):
    return folders.list_all(db)


@router.post("/folders", response_model=FolderOut, status_code=201)
def grant_folder(body: FolderGrant, request: Request, db: sqlite3.Connection = Depends(get_db)):
    """Explicitly allow BB4 to read text files in this folder (and subfolders).

    Granting only records permission; nothing is read until a scan is requested.
    """
    path = policy.validate_grant_path(body.path, data_dir=_data_dir(request))
    return folders.grant(db, path, body.project_id)


@router.patch("/folders/{folder_id}", response_model=FolderOut)
def link_folder(folder_id: int, body: FolderLink, db: sqlite3.Connection = Depends(get_db)):
    return folders.set_project(db, folder_id, body.project_id)


@router.delete("/folders/{folder_id}", status_code=204)
def revoke_folder(folder_id: int, db: sqlite3.Connection = Depends(get_db)):
    """Withdraw access and delete this folder's index. Your files are untouched."""
    if not folders.revoke(db, folder_id):
        raise NotFoundError(f"Folder {folder_id} not found")
    return Response(status_code=204)


@router.post("/folders/{folder_id}/scan", response_model=ScanReport)
def scan_folder(folder_id: int, request: Request, db: sqlite3.Connection = Depends(get_db)):
    report = scanner.scan_folder(db, folder_id, exclude_dirs=(_data_dir(request),))
    # New or changed files become searchable by meaning once embedded (background).
    if request.app.state.semantic is not None and (report["added"] or report["updated"]
                                                   or report["removed"]):
        request.app.state.semantic.sync_in_background(request.app.state.db_path)
    return report


@router.get("/files/search", response_model=list[FileHit])
def search_files(
    q: str = Query("", max_length=MAX_QUERY_LENGTH),
    limit: int = Query(20, ge=1, le=100),
    folder_id: int | None = None,
    db: sqlite3.Connection = Depends(get_db),
):
    return file_search.search_files(db, q, limit=limit, folder_id=folder_id)
