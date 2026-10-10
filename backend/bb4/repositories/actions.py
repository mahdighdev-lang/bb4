import sqlite3

from bb4.repositories._common import now, require_project, require_text, touch_project
from bb4.repositories.errors import NotFoundError


def add(conn: sqlite3.Connection, project_id: int, title: str) -> dict:
    title = require_text(title, "title")
    require_project(conn, project_id)
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO next_actions (project_id, title, created_at, updated_at) "
            "VALUES (?, ?, ?, ?)",
            (project_id, title, ts, ts),
        )
        touch_project(conn, project_id, ts)
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, action_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM next_actions WHERE id = ?", (action_id,)).fetchone()
    return _to_dict(row) if row else None


def list_for_project(
    conn: sqlite3.Connection, project_id: int, include_done: bool = True
) -> list[dict]:
    """Open actions first (oldest first), then completed ones."""
    sql = "SELECT * FROM next_actions WHERE project_id = ?"
    if not include_done:
        sql += " AND done = 0"
    sql += " ORDER BY done ASC, created_at ASC, id ASC"
    return [_to_dict(r) for r in conn.execute(sql, (project_id,)).fetchall()]


def update_title(conn: sqlite3.Connection, action_id: int, title: str) -> dict:
    title = require_text(title, "title")
    action = _require(conn, action_id)
    ts = now()
    with conn:
        conn.execute(
            "UPDATE next_actions SET title = ?, updated_at = ? WHERE id = ?",
            (title, ts, action_id),
        )
        touch_project(conn, action["project_id"], ts)
    return get(conn, action_id)


def set_done(conn: sqlite3.Connection, action_id: int, done: bool) -> dict:
    action = _require(conn, action_id)
    ts = now()
    with conn:
        conn.execute(
            "UPDATE next_actions SET done = ?, completed_at = ?, updated_at = ? WHERE id = ?",
            (int(done), ts if done else None, ts, action_id),
        )
        touch_project(conn, action["project_id"], ts)
    return get(conn, action_id)


def delete(conn: sqlite3.Connection, action_id: int) -> bool:
    action = get(conn, action_id)
    if action is None:
        return False
    with conn:
        conn.execute("DELETE FROM next_actions WHERE id = ?", (action_id,))
        touch_project(conn, action["project_id"], now())
    return True


def _require(conn: sqlite3.Connection, action_id: int) -> dict:
    action = get(conn, action_id)
    if action is None:
        raise NotFoundError(f"Next action {action_id} not found")
    return action


def _to_dict(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["done"] = bool(d["done"])
    return d
