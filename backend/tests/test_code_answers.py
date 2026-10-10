from bb4.chat import service
from bb4.llm.base import Completion
from bb4.llm.fake import FakeProvider
from bb4.repositories import chats, notes, projects

CODE = "Here is the game.\n```python\nboard = [' '] * 9\nprint(board[1])\n```"


def make(db):
    p = projects.create(db, "Games")
    notes.add(db, p["id"], "tic tac toe notes")
    return chats.create(db, "t", p["id"])


def test_array_indexing_in_code_is_not_a_citation(db):
    chat = make(db)
    msg = service.answer(db, FakeProvider(CODE), [], chat["id"], "write tic tac toe in python")
    assert msg["meta"]["cited"] == []
    assert "board[1]" in msg["content"] and "```python" in msg["content"]


def test_code_indentation_survives_cleaning():
    text = "Intro.\n```python\ndef f():\n    if True:\n        return 1\n```"
    assert "    if True:\n        return 1" in service.clean_reply(text)


def test_truncated_answers_are_flagged(db):
    chat = make(db)

    class Cut(FakeProvider):
        def generate(self, messages, **kw):
            c = super().generate(messages, **kw)
            return Completion(c.text, c.model, c.elapsed_ms, truncated=True)

    msg = service.answer(db, Cut("def f("), [], chat["id"], "write code please")
    assert msg["meta"]["truncated"] is True
    ok = service.answer(db, FakeProvider("fine"), [], chat["id"], "and again")
    assert ok["meta"]["truncated"] is False


def test_code_requests_get_room_and_a_prompt_that_allows_code(db):
    chat = make(db)
    fake = FakeProvider("ok")
    service.answer(db, fake, [], chat["id"], "write a python script")
    call = fake.calls[0]
    assert call["max_tokens"] == service.MAX_ANSWER_TOKENS >= 800
    assert "fenced code block" in call["messages"][0].content
