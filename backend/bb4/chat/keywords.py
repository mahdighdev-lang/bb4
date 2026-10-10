"""Pull the content words out of a conversational message.

Full-text search requires every word to match, so "what did I decide about the
tube material?" must become ["decide", "tube", "material"] to find anything.
"""

import re

_TOKEN = re.compile(r"\w+", re.UNICODE)

_STOP = frozenset(
    """a about after again all also am an and any are as at be been before but by can
    could did do does done for from get got had has have he her him his how i if in into
    is it its just let like me more most my of off on one or our out over please
    remind say see shall she should show so some tell than that the their them then
    there these they this those to too up us very was we were what when where which
    who whom why will with would yes you your yours hi hello hey thanks thank find give
    make know need want look looking help can't don't
    project projects note notes action actions task tasks next open still status
    current currently list items item thing things going stand
    search searching web online internet google browse""".split()
)


def keywords(text: str, limit: int = 6) -> list[str]:
    """Distinct content words, original order, case-folded."""
    seen: dict[str, None] = {}
    for token in _TOKEN.findall(text):
        word = token.casefold()
        if len(word) < 3 or word in _STOP or word.isdigit() and len(word) < 3:
            continue
        seen.setdefault(word, None)
        if len(seen) == limit:
            break
    return list(seen)
