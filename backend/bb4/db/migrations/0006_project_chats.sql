-- Chats can belong to a project; a project keeps a user-editable memory that all
-- of its chats can see; earlier messages are searchable for cross-chat recall.

-- Deleting a project must not destroy conversations: they fall back to General.
ALTER TABLE conversations ADD COLUMN project_id INTEGER
    REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX idx_conversations_project ON conversations(project_id);

CREATE TABLE project_memory (
    project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    content    TEXT NOT NULL CHECK (length(content) <= 4000),
    updated_at TEXT NOT NULL
);

-- rowid == messages.id, so deletes (including cascades) are O(log n).
CREATE VIRTUAL TABLE message_index USING fts5(
    content,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO message_index (rowid, content) SELECT id, content FROM messages;

CREATE TRIGGER message_index_ai AFTER INSERT ON messages BEGIN
    INSERT INTO message_index (rowid, content) VALUES (new.id, new.content);
END;
CREATE TRIGGER message_index_ad AFTER DELETE ON messages BEGIN
    DELETE FROM message_index WHERE rowid = old.id;
END;
