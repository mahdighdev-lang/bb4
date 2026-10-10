from bb4.chat.retrieval import retrieve
from bb4.repositories import notes, projects


def setup(db):
    long_notes = projects.create(db, "Workshop")
    notes.add(db, long_notes["id"], "The script failed during the run and we saw an error in the log")
    scope = projects.create(db, "Telescope")
    notes.add(db, scope["id"], "Budget for the telescope tube is 250 EUR, plywood decided")
    return long_notes, scope


def projects_in(ev):
    return {e.project_id for e in ev}


def test_long_question_needs_two_matching_words_across_everything(db):
    workshop, scope = setup(db)
    # Only "error" matches Workshop: one generic word out of four is noise.
    noisy = retrieve(db, ["modulenotfounderror", "requests", "python", "error"])
    assert workshop["id"] not in projects_in(noisy)
    # Two real matches are kept.
    real = retrieve(db, ["telescope", "budget", "tube", "unknownword"])
    assert scope["id"] in projects_in(real)


def test_short_questions_still_match_on_one_word(db):
    workshop, _ = setup(db)
    assert workshop["id"] in projects_in(retrieve(db, ["error"]))
    assert workshop["id"] in projects_in(retrieve(db, ["error", "log"]))


def test_a_project_chat_always_keeps_its_own_project(db):
    workshop, _ = setup(db)
    ev = retrieve(db, ["modulenotfounderror", "requests", "python", "zzz"], project_id=workshop["id"])
    assert workshop["id"] in projects_in(ev)
