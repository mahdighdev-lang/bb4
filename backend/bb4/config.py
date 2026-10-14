"""Runtime configuration, read from environment variables."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def get_ollama_url() -> str:
    """Local model server. Must be a loopback address (enforced by the adapter)."""
    return os.environ.get("BB4_OLLAMA_URL", "http://127.0.0.1:11434")


def get_default_model() -> str:
    """Model used until the user picks another in the UI."""
    # qwen2.5:7b passed BB4's evaluation (docs/decisions/0007); llama3.2:3b did not.
    return os.environ.get("BB4_OLLAMA_MODEL", "qwen2.5:7b")


def get_code_model() -> str | None:
    """Model for programming questions, used when installed; "off" disables it."""
    model = os.environ.get("BB4_CODE_MODEL", "qwen2.5-coder:7b").strip()
    return None if model.lower() in ("", "off", "none", "0") else model


def get_embed_model() -> str | None:
    """Local embedding model for semantic search; "off" disables it (keyword only)."""
    model = os.environ.get("BB4_EMBED_MODEL", "nomic-embed-text").strip()
    return None if model.lower() in ("", "off", "none", "0") else model


def get_embed_gpu() -> bool:
    """Run the embedding model on the GPU too (default: CPU, leaving the GPU to chat)."""
    return os.environ.get("BB4_EMBED_GPU", "").strip().lower() in ("1", "true", "yes")


def get_llm_timeout() -> float:
    """Seconds to wait for one completion (small local models can be slow)."""
    try:
        return max(5.0, float(os.environ.get("BB4_LLM_TIMEOUT", "180")))
    except ValueError:
        return 180.0


def get_voice_model() -> str:
    """Speech-to-text model: distilled Whisper small, English (~317 MB, MIT)."""
    return os.environ.get("BB4_VOICE_MODEL", "distil-small.en")


def get_voice_models_dir() -> Path:
    override = os.environ.get("BB4_VOICE_MODEL_DIR")
    return Path(override) if override else REPO_ROOT / "data" / "models" / "whisper"


def get_tts_models_dir() -> Path:
    override = os.environ.get("BB4_TTS_MODEL_DIR")
    return Path(override) if override else REPO_ROOT / "data" / "models" / "tts"


def get_voice_threads() -> int:
    """CPU threads for speech-to-text; leave cores for the chat model."""
    try:
        return max(1, int(os.environ.get("BB4_VOICE_THREADS", "4")))
    except ValueError:
        return 4


def get_brave_api_key() -> str | None:
    """Optional Brave Search API key (a secret: env / the git-ignored .env only)."""
    key = os.environ.get("BB4_BRAVE_API_KEY", "").strip()
    return key or None


def load_env_file(path: Path | None = None) -> int:
    """Load KEY=VALUE lines from the git-ignored .env into the environment.

    Real environment variables win (nothing is overridden). Returns how many
    values were set. A missing or unreadable file is not an error."""
    path = path or REPO_ROOT / ".env"
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return 0
    loaded = 0
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key and value and key not in os.environ:
            os.environ[key] = value
            loaded += 1
    return loaded


def get_db_path() -> Path:
    """Database file location: BB4_DB_PATH, else <repo>/data/bb4.db."""
    override = os.environ.get("BB4_DB_PATH")
    return Path(override) if override else REPO_ROOT / "data" / "bb4.db"
