"""Run the API: python -m bb4  (binds to 127.0.0.1 only)."""

import uvicorn

if __name__ == "__main__":
    uvicorn.run("bb4.main:create_app", factory=True, host="127.0.0.1", port=8000)
