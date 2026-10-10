from fastapi import APIRouter, Request

router = APIRouter(tags=["web"])


@router.get("/web/status")
def web_status(request: Request):
    """Which sources a web lookup would use (no network call, no key shown)."""
    names = [p.name for p in request.app.state.web_provider_factory()]
    return {"providers": names, "brave": "Brave Search" in names}
