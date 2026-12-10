"""What may be granted and what may be indexed. Pure functions; no I/O writes."""

import fnmatch
import os
from pathlib import Path

from bb4.errors import ValidationError

MAX_FILE_BYTES = 1_000_000
MAX_CONTENT_CHARS = 200_000

# Text-like files only. Anything else is never opened.
ALLOWED_EXTENSIONS = frozenset(
    ".txt .md .markdown .rst .org .csv .tsv .json .yaml .yml .toml .ini .cfg "
    ".xml .html .htm .css .scss .sql .py .pyi .js .jsx .ts .tsx .mjs .java .kt "
    ".c .h .cpp .hpp .cs .go .rs .rb .php .swift .sh .ps1 .bat .cmd .tex".split()
)

# Directories never descended into.
SKIP_DIR_NAMES = frozenset(
    {
        "node_modules", "__pycache__", ".git", ".hg", ".svn", ".venv", "venv",
        "env", "dist", "build", "target", "site-packages", ".idea", ".vscode",
        "$recycle.bin", "system volume information",
    }
)

# Files that probably hold secrets are never read, whatever their extension.
SECRET_NAME_PATTERNS = (
    ".env", ".env.*", "*.env", "*.pem", "*.key", "*.pfx", "*.p12", "*.ppk",
    "*.keystore", "*.jks", "*.kdbx", "id_rsa*", "id_dsa*", "id_ecdsa*",
    "id_ed25519*", "*credential*", "*secret*", "*password*", "*.token",
    ".netrc", ".npmrc", ".pypirc", "*.tfstate", "*.tfvars",
)


def is_secret_name(name: str) -> bool:
    lowered = name.lower()
    return any(fnmatch.fnmatchcase(lowered, pat) for pat in SECRET_NAME_PATTERNS)


def is_eligible_file(name: str) -> bool:
    return Path(name).suffix.lower() in ALLOWED_EXTENSIONS and not is_secret_name(name)


def should_skip_dir(name: str) -> bool:
    return name.startswith(".") or name.lower() in SKIP_DIR_NAMES


def norm(path: str | Path) -> Path:
    """Case-folded (on Windows) form used only for comparisons."""
    return Path(os.path.normcase(str(path)))


def is_within(child: str | Path, parent: str | Path) -> bool:
    c, p = norm(child), norm(parent)
    return c == p or p in c.parents


def forbidden_roots(data_dir: Path | None = None) -> list[Path]:
    """Locations that may never be granted (or be inside a grant)."""
    roots: list[Path] = []
    for var in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
        value = os.environ.get(var)
        if value:
            roots.append(Path(value))
    home = Path.home()
    roots.append(home / "AppData")
    from bb4 import platforms

    if platforms.is_macos():
        # the system, apps, and every app's own data (Library holds mail, keychains, browsers)
        roots += [Path("/System"), Path("/Library"), Path("/Applications"), Path("/private/etc"),
                  Path("/usr"), Path("/bin"), Path("/sbin"), Path("/opt"), home / "Library"]
    if data_dir is not None:
        roots.append(data_dir)  # BB4's own database, backups and snapshots
    return roots


def validate_grant_path(raw: str, data_dir: Path | None = None) -> Path:
    """Return the resolved folder path, or raise ValidationError."""
    text = (raw or "").strip().strip('"').strip()
    if not text:
        raise ValidationError("path must not be blank")
    if text.startswith(("\\\\", "//")):
        raise ValidationError("Network (UNC) paths are not supported")
    candidate = Path(text)
    if not candidate.is_absolute():
        raise ValidationError("path must be absolute, e.g. D:\\Documents")
    try:
        resolved = candidate.resolve(strict=True)
    except OSError:
        raise ValidationError("That folder does not exist or cannot be accessed") from None
    if not resolved.is_dir():
        raise ValidationError("path must be a folder, not a file")
    if resolved.parent == resolved:
        raise ValidationError("A whole drive cannot be granted; choose a specific folder")
    if norm(resolved) == norm(Path.home()):
        raise ValidationError("Your entire user folder is too broad; choose a subfolder")
    for root in forbidden_roots(data_dir):
        if is_within(resolved, root):
            raise ValidationError(f"{root} is a protected location and cannot be granted")
    return resolved
