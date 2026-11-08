"""Folder grants, the read-only scanner and file search."""

import hashlib
import os
import time
from pathlib import Path

import pytest

from bb4.files import policy, scanner
from bb4.repositories import (
    ConflictError, NotFoundError, ValidationError, file_search, folders, projects,
)


@pytest.fixture(autouse=True)
def fake_home(tmp_path, monkeypatch):
    """pytest's tmp dir is itself under the real AppData (which policy forbids),
    so give the policy an isolated home that is not an ancestor of tmp_path."""
    home = tmp_path / "home" / "user"
    (home / "AppData" / "Local").mkdir(parents=True)
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    return home


def write(root: Path, rel: str, text: str | bytes = "hello") -> Path:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(text, bytes):
        p.write_bytes(text)
    else:
        p.write_text(text, encoding="utf-8")
    return p


def tree_fingerprint(root: Path) -> dict:
    """Everything observable about a tree: names, sizes, mtimes, content hashes."""
    out = {}
    for p in sorted(root.rglob("*")):
        st = p.stat()
        digest = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None
        out[str(p.relative_to(root))] = (st.st_size, st.st_mtime_ns, digest)
    return out


@pytest.fixture
def docs(tmp_path):
    root = tmp_path / "docs"
    write(root, "readme.md", "# Rocket notes\nNozzle design review")
    write(root, "src/engine.py", "def ignite():\n    return 'combustion chamber'")
    write(root, "notes/todo.txt", "buy titanium bolts")
    return root


@pytest.fixture
def folder(db, docs):
    return folders.grant(db, policy.validate_grant_path(str(docs)))


def rels(db, folder_id):
    rows = db.execute(
        "SELECT rel_path FROM indexed_files WHERE folder_id = ? ORDER BY rel_path", (folder_id,)
    )
    return [r["rel_path"] for r in rows]


# --- grant policy -----------------------------------------------------------

def test_validate_accepts_normal_folder(docs):
    assert policy.validate_grant_path(f'  "{docs}"  ') == docs.resolve()


@pytest.mark.parametrize(
    "bad,why",
    [
        ("", "blank"),
        ("relative\\path", "absolute"),
        ("\\\\server\\share", "UNC"),
        ("D:\\definitely\\not\\here\\xyz", "does not exist"),
    ],
)
def test_validate_rejects_bad_paths(bad, why):
    with pytest.raises(ValidationError):
        policy.validate_grant_path(bad)


def test_validate_rejects_file_drive_root_home_and_system(tmp_path, docs):
    f = write(tmp_path, "a.txt")
    with pytest.raises(ValidationError, match="folder"):
        policy.validate_grant_path(str(f))
    with pytest.raises(ValidationError, match="drive"):
        policy.validate_grant_path(Path(docs.anchor).as_posix())
    with pytest.raises(ValidationError, match="user folder"):
        policy.validate_grant_path(str(Path.home()))
    windir = os.environ.get("SystemRoot")
    if windir:
        with pytest.raises(ValidationError, match="protected"):
            policy.validate_grant_path(windir)


def test_validate_rejects_appdata_but_allows_documents(fake_home):
    docs_dir = fake_home / "Documents" / "work"
    docs_dir.mkdir(parents=True)
    assert policy.validate_grant_path(str(docs_dir)) == docs_dir.resolve()
    with pytest.raises(ValidationError, match="protected"):
        policy.validate_grant_path(str(fake_home / "AppData" / "Local"))


def test_validate_rejects_bb4_data_dir(tmp_path):
    data = tmp_path / "data"
    (data / "backups").mkdir(parents=True)
    with pytest.raises(ValidationError, match="protected"):
        policy.validate_grant_path(str(data), data_dir=data)
    with pytest.raises(ValidationError, match="protected"):
        policy.validate_grant_path(str(data / "backups"), data_dir=data)


def test_overlapping_and_duplicate_grants_conflict(db, docs):
    folders.grant(db, policy.validate_grant_path(str(docs)))
    with pytest.raises(ConflictError):
        folders.grant(db, docs)  # duplicate
    with pytest.raises(ConflictError):
        folders.grant(db, policy.validate_grant_path(str(docs / "src")))  # nested
    with pytest.raises(ConflictError):
        folders.grant(db, docs.parent)  # ancestor


def test_grant_requires_existing_project(db, docs):
    with pytest.raises(NotFoundError):
        folders.grant(db, docs, project_id=999)
    p = projects.create(db, "P")
    assert folders.grant(db, docs, project_id=p["id"])["project_id"] == p["id"]


def test_deleting_project_unlinks_folder_but_keeps_grant(db, docs):
    p = projects.create(db, "P")
    f = folders.grant(db, docs, project_id=p["id"])
    projects.delete(db, p["id"])
    assert folders.get(db, f["id"])["project_id"] is None


# --- scanning ---------------------------------------------------------------

def test_scan_indexes_text_files(db, folder):
    report = scanner.scan_folder(db, folder["id"])
    assert report["added"] == 3 and report["files_indexed"] == 3
    assert rels(db, folder["id"]) == ["notes/todo.txt", "readme.md", "src/engine.py"]
    assert folders.get(db, folder["id"])["last_scanned_at"]
    assert folders.get(db, folder["id"])["file_count"] == 3


def test_scan_never_modifies_the_folder(db, folder, docs):
    before = tree_fingerprint(docs)
    scanner.scan_folder(db, folder["id"])
    write(docs, "extra.md", "x")  # simulate user change, then rescan + revoke
    after_write = tree_fingerprint(docs)
    scanner.scan_folder(db, folder["id"])
    folders.revoke(db, folder["id"])
    assert tree_fingerprint(docs) == after_write
    assert set(before) <= set(after_write)


def test_skips_ineligible_files_and_dirs(db, folder, docs):
    write(docs, "image.png", b"\x89PNG\r\n")
    write(docs, "archive.zip", b"PK\x03\x04")
    write(docs, "node_modules/lib/index.js", "module.exports = 1")
    write(docs, ".git/config.txt", "hidden")
    write(docs, ".hidden/notes.md", "hidden dir")
    write(docs, "__pycache__/x.py", "cache")
    write(docs, "big.txt", "a" * (policy.MAX_FILE_BYTES + 1))
    write(docs, "binary.txt", b"abc\x00def")
    report = scanner.scan_folder(db, folder["id"])
    assert rels(db, folder["id"]) == ["notes/todo.txt", "readme.md", "src/engine.py"]
    assert report["skipped_large"] == 1 and report["skipped_binary"] == 1


@pytest.mark.parametrize(
    "name",
    [".env", ".env.production", "secrets.json", "my_credentials.txt",
     "server.pem", "id_rsa", "id_rsa.pub", "wallet.key", "passwords.md", "prod.tfvars"],
)
def test_secret_looking_files_are_never_read(db, folder, docs, name):
    write(docs, name, "API_KEY=sk-should-never-be-indexed")
    scanner.scan_folder(db, folder["id"])
    assert name not in rels(db, folder["id"])
    assert file_search.search_files(db, "sk-should-never-be-indexed") == []
    assert file_search.search_files(db, "API_KEY") == []


def test_incremental_scan(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    r = scanner.scan_folder(db, folder["id"])
    assert (r["added"], r["updated"], r["unchanged"], r["removed"]) == (0, 0, 3, 0)

    p = docs / "readme.md"
    p.write_text("# Changed\nentirely new content about gyroscopes", encoding="utf-8")
    st = p.stat()
    os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))  # force mtime change
    (docs / "notes" / "todo.txt").unlink()
    write(docs, "new.md", "fresh file")
    r = scanner.scan_folder(db, folder["id"])
    assert (r["added"], r["updated"], r["removed"], r["unchanged"]) == (1, 1, 1, 1)

    assert file_search.search_files(db, "gyroscopes")[0]["rel_path"] == "readme.md"
    assert file_search.search_files(db, "nozzle") == []  # old content gone
    assert file_search.search_files(db, "titanium") == []  # removed file gone
    assert file_search.search_files(db, "fresh")[0]["rel_path"] == "new.md"


def test_unreachable_folder_keeps_existing_index(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    moved = docs.parent / "moved"
    docs.rename(moved)
    with pytest.raises(ConflictError, match="unchanged"):
        scanner.scan_folder(db, folder["id"])
    assert len(rels(db, folder["id"])) == 3
    assert file_search.search_files(db, "titanium")  # still searchable


def test_truncated_scan_does_not_delete_unseen_entries(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    r = scanner.scan_folder(db, folder["id"], max_files=1)
    assert r["truncated"] is True and r["removed"] == 0
    assert len(rels(db, folder["id"])) == 3


def test_time_cap_truncates(db, folder):
    r = scanner.scan_folder(db, folder["id"], max_seconds=-1)
    assert r["truncated"] is True and r["added"] == 0


def test_excluded_dirs_are_skipped(db, folder, docs):
    write(docs, "private/plans.md", "exclude me")
    scanner.scan_folder(db, folder["id"], exclude_dirs=(docs / "private",))
    assert "private/plans.md" not in rels(db, folder["id"])


def test_symlinks_are_not_followed(db, folder, docs, tmp_path):
    outside = tmp_path / "outside"
    write(outside, "leak.txt", "outside the granted tree")
    try:
        os.symlink(outside, docs / "link_dir", target_is_directory=True)
        os.symlink(outside / "leak.txt", docs / "link_file.txt")
    except (OSError, NotImplementedError):
        pytest.skip("symlink creation not permitted on this system")
    r = scanner.scan_folder(db, folder["id"])
    assert r["skipped_links"] >= 1
    assert file_search.search_files(db, "outside the granted tree") == []
    assert not any("link" in p for p in rels(db, folder["id"]))


@pytest.mark.skipif(os.name != "nt", reason="junctions are Windows-only")
def test_junctions_are_not_followed(db, folder, docs, tmp_path):
    import subprocess

    outside = tmp_path / "outside_j"
    write(outside, "leak.txt", "junction escape content")
    result = subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(docs / "jlink"), str(outside)],
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr
    assert os.path.isjunction(docs / "jlink")
    r = scanner.scan_folder(db, folder["id"])
    assert r["skipped_links"] >= 1
    assert file_search.search_files(db, "junction escape content") == []
    assert (outside / "leak.txt").exists()  # target untouched


def test_non_utf8_file_is_indexed_without_crashing(db, folder, docs):
    write(docs, "latin.txt", "caf\xe9 au lait".encode("latin-1"))
    scanner.scan_folder(db, folder["id"])
    assert file_search.search_files(db, "lait")


def test_concurrent_scan_of_same_folder_is_refused(db, folder):
    scanner._active.add(folder["id"])
    try:
        with pytest.raises(ConflictError, match="already"):
            scanner.scan_folder(db, folder["id"])
    finally:
        scanner._active.discard(folder["id"])


def test_scan_unknown_folder(db):
    with pytest.raises(NotFoundError):
        scanner.scan_folder(db, 999)


# --- search -----------------------------------------------------------------

def test_search_content_path_and_snippet(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    [hit] = file_search.search_files(db, "combustion")
    assert hit["rel_path"] == "src/engine.py"
    assert hit["path"] == str(docs.resolve() / "src" / "engine.py")
    assert file_search.MARK_START + "combustion" + file_search.MARK_END in hit["snippet"]
    assert [h["rel_path"] for h in file_search.search_files(db, "engine")] == ["src/engine.py"]
    assert file_search.search_files(db, "combust")  # prefix


def test_search_requires_all_words_in_same_file(db, folder):
    scanner.scan_folder(db, folder["id"])
    assert len(file_search.search_files(db, "rocket nozzle")) == 1
    assert file_search.search_files(db, "rocket titanium") == []  # different files


def test_path_match_outranks_content_match(db, folder, docs):
    write(docs, "kayak.md", "unrelated words")
    write(docs, "other.md", "I mention kayak once in passing here")
    scanner.scan_folder(db, folder["id"])
    assert [h["rel_path"] for h in file_search.search_files(db, "kayak")][0] == "kayak.md"


@pytest.mark.parametrize("hostile", ['"', "AND", "NEAR(a b)", "a:b", "*", "(", "x' OR 1=1 --"])
def test_search_hostile_input(db, folder, hostile):
    scanner.scan_folder(db, folder["id"])
    assert isinstance(file_search.search_files(db, hostile), list)


def test_search_validation_and_blank(db, folder):
    assert file_search.search_files(db, "   ") == []
    with pytest.raises(ValidationError):
        file_search.search_files(db, "x" * 201)
    with pytest.raises(ValidationError):
        file_search.search_files(db, "x", limit=0)


def test_search_folder_filter_and_project_link(db, tmp_path, docs):
    other = tmp_path / "other"
    write(other, "plan.md", "rocket schedule")
    p = projects.create(db, "Rocket")
    a = folders.grant(db, docs.resolve(), project_id=p["id"])
    b = folders.grant(db, other.resolve())
    scanner.scan_folder(db, a["id"])
    scanner.scan_folder(db, b["id"])
    both = file_search.search_files(db, "rocket")
    assert {h["folder_id"] for h in both} == {a["id"], b["id"]}
    only_b = file_search.search_files(db, "rocket", folder_id=b["id"])
    assert [h["rel_path"] for h in only_b] == ["plan.md"] and only_b[0]["project_id"] is None
    only_a = file_search.search_files(db, "rocket", folder_id=a["id"])
    assert only_a[0]["project_id"] == p["id"]


def test_revoke_removes_index_but_not_files(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    assert file_search.search_files(db, "titanium")
    before = tree_fingerprint(docs)
    assert folders.revoke(db, folder["id"]) is True
    assert file_search.search_files(db, "titanium") == []
    assert db.execute("SELECT count(*) FROM indexed_files").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM file_index").fetchone()[0] == 0
    assert tree_fingerprint(docs) == before
    assert folders.revoke(db, folder["id"]) is False


def test_fts_rows_match_indexed_files(db, folder, docs):
    scanner.scan_folder(db, folder["id"])
    (docs / "readme.md").unlink()
    scanner.scan_folder(db, folder["id"])
    n_files = db.execute("SELECT count(*) FROM indexed_files").fetchone()[0]
    n_fts = db.execute("SELECT count(*) FROM file_index").fetchone()[0]
    assert n_files == n_fts == 2


def test_large_scan_and_revoke_is_fast(db, tmp_path):
    root = tmp_path / "many"
    for i in range(1500):
        write(root, f"d{i % 15}/f{i}.txt", f"document number {i} common words")
    f = folders.grant(db, root.resolve())
    start = time.perf_counter()
    r = scanner.scan_folder(db, f["id"])
    assert r["added"] == 1500
    folders.revoke(db, f["id"])  # would be O(n^2) without rowid-keyed deletes
    assert time.perf_counter() - start < 20
