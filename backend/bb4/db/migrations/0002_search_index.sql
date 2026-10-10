-- Full-text search over projects, notes and next actions.
-- One FTS5 table; triggers keep it in sync with the source tables.
-- (Cascaded deletes from projects fire the child-table delete triggers.)

CREATE VIRTUAL TABLE search_index USING fts5(
    kind UNINDEXED,        -- 'project' | 'note' | 'action'
    ref_id UNINDEXED,      -- id in the source table
    project_id UNINDEXED,  -- owning project
    title,                 -- project name / action title
    body,                  -- project description / note body
    tokenize = 'unicode61 remove_diacritics 2'
);

-- Backfill existing rows.
INSERT INTO search_index (kind, ref_id, project_id, title, body)
    SELECT 'project', id, id, name, description FROM projects;
INSERT INTO search_index (kind, ref_id, project_id, title, body)
    SELECT 'note', id, project_id, '', body FROM notes;
INSERT INTO search_index (kind, ref_id, project_id, title, body)
    SELECT 'action', id, project_id, title, '' FROM next_actions;

-- projects
CREATE TRIGGER search_projects_ai AFTER INSERT ON projects BEGIN
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('project', new.id, new.id, new.name, new.description);
END;
CREATE TRIGGER search_projects_au AFTER UPDATE OF name, description ON projects BEGIN
    DELETE FROM search_index WHERE kind = 'project' AND ref_id = old.id;
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('project', new.id, new.id, new.name, new.description);
END;
CREATE TRIGGER search_projects_ad AFTER DELETE ON projects BEGIN
    DELETE FROM search_index WHERE kind = 'project' AND ref_id = old.id;
END;

-- notes
CREATE TRIGGER search_notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('note', new.id, new.project_id, '', new.body);
END;
CREATE TRIGGER search_notes_au AFTER UPDATE OF body ON notes BEGIN
    DELETE FROM search_index WHERE kind = 'note' AND ref_id = old.id;
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('note', new.id, new.project_id, '', new.body);
END;
CREATE TRIGGER search_notes_ad AFTER DELETE ON notes BEGIN
    DELETE FROM search_index WHERE kind = 'note' AND ref_id = old.id;
END;

-- next actions
CREATE TRIGGER search_actions_ai AFTER INSERT ON next_actions BEGIN
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('action', new.id, new.project_id, new.title, '');
END;
CREATE TRIGGER search_actions_au AFTER UPDATE OF title ON next_actions BEGIN
    DELETE FROM search_index WHERE kind = 'action' AND ref_id = old.id;
    INSERT INTO search_index (kind, ref_id, project_id, title, body)
    VALUES ('action', new.id, new.project_id, new.title, '');
END;
CREATE TRIGGER search_actions_ad AFTER DELETE ON next_actions BEGIN
    DELETE FROM search_index WHERE kind = 'action' AND ref_id = old.id;
END;
