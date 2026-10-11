"""Follow-up detection: cheap, no model call."""

import pytest

from bb4.chat import service
from bb4.chat.followup import is_follow_up, with_context
from bb4.llm.fake import FakeProvider
from bb4.repositories import chats, notes, projects


@pytest.mark.parametrize("text", [
    "and the budget?",
    "what about the mirror?",
    "how much does that cost?",
    "when is it due?",
    "Also the deadline",
    "why?",
])
def test_follow_ups(text):
    assert is_follow_up(text)


@pytest.mark.parametrize("text", [
    "What is the budget for the telescope tube?",
    "Show my garden tomato planting schedule",
    "Write a python script that renames photos by date",
    "telescope mirror supplier",
])
def test_standalone_questions(text):
    assert not is_follow_up(text)


def test_with_context_borrows_the_previous_topic():
    kws, query = with_context("how much does that cost?", "Tell me about the telescope mirror")
    assert kws[0] == "much" or "cost" in kws
    assert "telescope" in kws and "mirror" in kws
    assert query.startswith("Tell me about the telescope mirror")


def test_standalone_question_is_left_alone():
    q = "What is the budget for the telescope tube?"
    assert with_context(q, "something about the garden") == (
        ["budget", "telescope", "tube"], q)


def test_first_message_has_no_previous_question():
    assert with_context("and the budget?", None) == (["budget"], "and the budget?")


def test_pronoun_follow_up_finds_the_previous_projects_notes(db):
    scope = projects.create(db, "Telescope")
    notes.add(db, scope["id"], "Mirror supplier quoted 180 EUR, delivery in March.")
    garden = projects.create(db, "Garden")
    notes.add(db, garden["id"], "Seeds cost 12 EUR.")
    chat = chats.create(db)
    service.answer(db, FakeProvider("ok"), [], chat["id"], "Who is the telescope mirror supplier?")
    fake = FakeProvider("March [2].")
    msg = service.answer(db, fake, [], chat["id"], "when does it arrive?")
    labels = {s["project_id"] for s in msg["meta"]["sources"]}
    assert scope["id"] in labels
