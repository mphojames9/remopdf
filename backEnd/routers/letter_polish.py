"""
Things a finished cover letter must get right, done in code because asking the model is not enough:

    - a live product is not "an independent project"
    - a figure the resume states ("400+ automated tests") is not swapped for "comprehensive automated tests"
    - sentences that only say what something "demonstrates" are filler
    - availability stated in the resume appears in the letter
    - a quality standard from earlier work (ISO 9001) is used in a full letter

    polish(source, body)          -> str    fixes applied to the finished letter
    missing(source, body, full)   -> [str]  instructions for the model's second try

Pure Python: see tests/test_letter_polish.py.
"""
import re
from typing import List

_SENTENCE_RE = re.compile(r"(?<=[.!?])[ \t]+")

# --------------------------------------------------------------------------- #
#                               a live product                                #
# --------------------------------------------------------------------------- #

_LIVE_RE = re.compile(r"\b(production|shipped|live|deployed|paid (?:plans|subscriptions))\b", re.I)
_SIDE_PROJECT_RE = re.compile(
    r"(?P<article>\b[Aa]n?\s+)?\b(?:independent|personal|side|hobby|solo)(?:[- ](?:SaaS|software|web))?\s+(?:project|product)\b",
    re.I,
)


def _product_wording(source: str, body: str) -> str:
    if not _LIVE_RE.search(source):
        return body

    def swap(match) -> str:
        article = match.group("article")
        if article:
            article = "A " if article[0] == "A" else "a "
        return (article or "") + "live web product"

    return _SIDE_PROJECT_RE.sub(swap, body)


# --------------------------------------------------------------------------- #
#                         figures swapped for adjectives                      #
# --------------------------------------------------------------------------- #

# "400+ automated tests", "44 templates", "44-template"
_FIGURE_RE = re.compile(
    r"(?<![\w.])(?P<figure>\d[\d,]*\+?)[\s-]+(?P<what>(?:(?:automated|unit|integration|resume)\s+)?(?:tests?|templates?))\b", re.I
)
_VAGUE = r"(?:comprehensive|extensive|thorough|numerous|many|multiple|a (?:large |comprehensive |full )?suite of)"


def _stated_figures(source: str, body: str) -> str:
    for stated in _FIGURE_RE.finditer(source):
        what = stated.group("what")
        if not what.lower().endswith("s"):
            what += "s"
        pattern = re.compile(rf"\b{_VAGUE}\s+(?={re.escape(what)}\b)", re.I)
        body = pattern.sub(stated.group("figure") + " ", body)
    return body


# --------------------------------------------------------------------------- #
#                                    filler                                   #
# --------------------------------------------------------------------------- #

# "My work demonstrates practical software development ..." (but not "... shows in how carefully I test")
_FILLER_RE = re.compile(
    r"^(?:My|This|These|That|Those)\s+(?:work|experience|background|projects?|roles?|history)\s+"
    r"(?:demonstrates?|shows?|showcases?|reflects?|highlights?)\b(?!\s+in\b)",
    re.I,
)


def _without_filler(body: str) -> str:
    paragraphs: List[str] = []
    for paragraph in re.split(r"\n\s*\n", body):
        rows = []
        for line in paragraph.split("\n"):
            kept = [s for s in _SENTENCE_RE.split(line.strip()) if s and not _FILLER_RE.match(s)]
            if kept:
                rows.append(" ".join(kept))
        if rows:
            paragraphs.append("\n".join(rows))
    return "\n\n".join(paragraphs)


# --------------------------------------------------------------------------- #
#                                 availability                                #
# --------------------------------------------------------------------------- #

_NOW_RE = re.compile(r"\bavailable(?: to start)? immediately\b|\bimmediately available\b|\bstart date:\s*immediately\b", re.I)
_SAID_RE = re.compile(r"\bavailab\w+|\bimmediately\b|\bnotice period\b|\bI can start\b", re.I)
_PLACES = (("remote", r"\bremote\b"), ("hybrid", r"\bhybrid\b"), ("on-site", r"\bon[- ]?site\b"))


def availability_sentence(source: str) -> str:
    """The sentence the resume supports, or "" when it says nothing about when or how the applicant can work."""
    offered = " ".join(
        s for s in re.split(r"(?<=[.!?])\s+|\n", source) if re.search(r"\bopen to\b|\bavailab|\bwork type\b", s, re.I)
    )
    places = [name for name, pattern in _PLACES if re.search(pattern, offered, re.I)]
    listed = ", ".join(places[:-1]) + " or " + places[-1] if len(places) > 1 else "".join(places)
    if _NOW_RE.search(source):
        return "I am available immediately" + (f" and open to {listed} work." if listed else ".")
    return f"I am open to {listed} work." if listed and re.search(r"\bopen to\b|\bwork type\b", offered, re.I) else ""


def _with_availability(source: str, body: str) -> str:
    sentence = availability_sentence(source)
    if not sentence or not body or _SAID_RE.search(body):
        return body
    paragraphs = body.split("\n\n")
    if len(paragraphs) == 1:
        return f"{body}\n\n{sentence}"
    paragraphs[-1] = f"{sentence} {paragraphs[-1]}"  # just before the invitation to interview
    return "\n\n".join(paragraphs)


# --------------------------------------------------------------------------- #

def polish(source: str, body: str) -> str:
    body = _stated_figures(source, _product_wording(source, body))
    return _with_availability(source, _without_filler(body))


def missing(source: str, body: str, full: bool) -> List[str]:
    """Strengths a full letter left out. Sent to the model once; never forced into the text."""
    if not full:
        return []
    out: List[str] = []
    standard = re.search(r"\bISO\s?\d{4,5}\b", source)
    if standard and not re.search(r"\bISO\b", body):
        out.append(
            f"Add one or two sentences on the applicant's {standard.group(0)} experience, as the resume states it, and how "
            "that discipline carries into this job. Do not claim they did that work in this field."
        )
    tests = next((m for m in _FIGURE_RE.finditer(source) if m.group("what").lower().endswith("tests")), None)
    if tests and tests.group("figure") not in body:
        out.append(f"Mention the {tests.group('figure')} {tests.group('what')} the resume states.")
    return out
