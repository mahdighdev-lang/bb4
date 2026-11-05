"""Quitting BB4 for good: the island's power sheet (Quit BB4) and the Windows tray's Quit ask
here. BB4 answers, then stops with QUIT_EXIT_CODE; the start scripts and the launcher see that
code, close the island too and end quietly (no "stopped unexpectedly")."""

from fastapi import APIRouter, Header, HTTPException, Request

router = APIRouter(tags=["meta"])

QUIT_EXIT_CODE = 10  # the backend's exit code after a quit (scripts/start-bb4.*, the launcher)
QUIT_HEADER = "yes"  # X-BB4-Quit: a web page can't send BB4 this header (BB4 allows no CORS)


@router.post("/app/quit", status_code=202)
def quit_bb4(request: Request, x_bb4_quit: str | None = Header(default=None)):
    """Stops BB4 after answering. Only BB4's own island and launcher send the header it needs."""
    if x_bb4_quit != QUIT_HEADER:
        raise HTTPException(status_code=403, detail="Only BB4's island and launcher can quit BB4.")
    stop = request.app.state.on_quit
    if stop is None:
        raise HTTPException(status_code=409, detail="This BB4 wasn't started in a way that can quit from here.")
    stop()
    return {"quitting": True}
