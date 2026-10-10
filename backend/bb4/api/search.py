import sqlite3

from fastapi import APIRouter, Depends, Query

from bb4.api.deps import get_db
from bb4.api.schemas import SearchResult, Status
from bb4.repositories import search

router = APIRouter(tags=["search"])


@router.get("/search", response_model=list[SearchResult])
def search_projects(
    q: str = Query("", max_length=search.MAX_QUERY_LENGTH),
    limit: int = Query(20, ge=1, le=100),
    status: Status | None = None,
    db: sqlite3.Connection = Depends(get_db),
):
    """Command-bar search. A blank query returns an empty list."""
    return search.search(db, q, limit=limit, status=status)
