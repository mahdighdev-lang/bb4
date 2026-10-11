"""Recognising follow-up questions without asking the model.

"and the budget?" or "how much does that cost?" only make sense together with
the previous question. Rewriting them with the chat model would cost seconds
per turn on a small machine, so BB4 uses cheap signals instead and searches
with the previous question's words added.
"""

import re

from bb4.chat.keywords import keywords

# Openers that continue the previous topic.
_OPENER = re.compile(
    r"^\s*(?:and|also|plus|so|then|but|or|what about|how about|and what about|"
    r"what else|anything else|same for|ok(?:ay)?,?\s+(?:and|what|how))\b",
    re.IGNORECASE,
)
# Words that point back at something named earlier.
_REFERENCE = re.compile(
    r"\b(?:it|its|it's|that|this|those|these|they|them|their|there|he|she|him|her|"
    r"the same|the other|the last|the first|above|previous|earlier)\b",
    re.IGNORECASE,
)
MAX_FOLLOW_UP_KEYWORDS = 3  # a message with more content words stands on its own


def is_follow_up(text: str) -> bool:
    kws = keywords(text)
    if len(kws) < 2:
        return True
    if len(kws) > MAX_FOLLOW_UP_KEYWORDS:
        return False
    return bool(_OPENER.search(text) or _REFERENCE.search(text))


def with_context(text: str, previous_question: str | None) -> tuple[list[str], str]:
    """(keywords, semantic query) for a message, borrowing the previous
    question's topic when the message is a follow-up. The message's own words
    always come first, so they win when the keyword list is capped."""
    kws = keywords(text)
    if not previous_question or not is_follow_up(text):
        return kws, text
    merged = (kws + [k for k in keywords(previous_question) if k not in kws])[:6]
    return merged, f"{previous_question} {text}"
