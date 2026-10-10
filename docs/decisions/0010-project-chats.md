# 0010 — Project chats and project memory

**Status:** accepted

## Context
Chats were one global list. The user wants each project to have its own
chats, several per project, and for those chats to be "bound" to each other.

## Decision
- **A chat belongs to one project or to "General"** (`conversations.project_id`,
  nullable). Chats can be created inside a project, moved between projects, or
  moved back to General.
- **Deleting a project never deletes its chats**: `ON DELETE SET NULL` returns
  them to General. The project's memory is deleted with it (it is project data).
- **Strict isolation.** A project chat retrieves only that project's notes,
  actions and the folders linked to it. A General chat still searches
  everything. Memory and sibling-chat recall never cross project boundaries.
  This also contains prompt injection: a poisoned note in one project cannot
  reach another project's chats.
- **"Bound" = two mechanisms, both visible as sources:**
  1. **Project memory**: a short, plain-text note (<= 2,000 chars) that every
     chat in the project reads first. It is edited only by the user: typing,
     "Remember this" on an answer (appends one line), or accepting a model draft.
  2. **Sibling-chat recall**: relevant earlier messages from *other* chats of the
     same project, found with full-text search (`message_index`, rowid = message
     id) and given to the model as data.
- **The model never writes memory on its own.** "Suggest an update" returns a
  draft that is shown for review; saving is a separate explicit action.
  Automatic rewriting after every turn was rejected: it would make the next
  message wait on a ~3 s generation, it drifts, and it could persist an injected
  instruction forever.
- **Same safety filters as everything else:** memory, sibling messages and the
  project name pass through the instruction-like-text filter; flagged items are
  withheld and shown as "left out". The memory draft is discarded if it looks
  unsafe, and its input transcript is sanitised.
- A project chat always includes the project's own header (name, description,
  open actions), so "what's still open?" works with no keywords.

## Consequences
- Recall is keyword-based, so it can miss paraphrases.
- Memory is small by design; long histories are not summarised automatically.
- Moving a chat changes what it can see from then on (not retroactively).
- Chats of a deleted project become General chats and keep their text, which may
  mention that project's content.
