"""
How much experience may a cover letter claim?

The app used to count from the first job's start year to today and hand that one number to the model. A resume with
factory management from 2014 and software work from 2024 became "a Full-Stack Software Engineer with twelve years of
experience". This module decides the number on the server, counts only work in the same field as the position, and
checks the finished letter for years, praise and "I match your requirements" lines the resume does not back.

    relevant_years(jobs, position, profession)     -> int   0 = state no number
    is_entry_level(position)                       -> bool
    problems(source, body, years, target)          -> [str] instructions for the model's second try
    strip_claims(source, body, years, target)      -> str   removes unbacked phrases, keeping the rest of the sentence
    drop_unbacked_years(source, body, years, target) -> str removes any sentence still making an unbacked claim

Pure Python: see tests/test_letter_experience.py.
"""
import datetime as _dt
import re
from typing import List, Optional, Sequence, Set, Tuple

from routers.summary_guard import parse_month, parse_year

# --------------------------------------------------------------------------- #
#                                which field is it                            #
# --------------------------------------------------------------------------- #

_FIELDS = {
    "software": r"software|developer|programm\w+|full[- ]?stack|front[- ]?end|back[- ]?end|\bweb\b|devops|\bcoding\b",
    "operations": r"\bproduction\b|\boperations?\b|manufactur\w*|\bfactory\b|\bplant\b|assembly|fabricat\w*|finisher|\bquality\b",
    "logistics": r"warehous\w*|logistic\w*|supply chain|\bstock\b|dispatch|inventory|\bdriver\b|\bfleet\b",
    "sales": r"\bsales\b|business develop\w*|account manag\w*",
    "admin": r"\badmin\w*|\bclerk\b|secretar\w*|receptionist|\boffice\b|data captur\w*",
    "finance": r"accountant|accounting|bookkeep\w*|payroll|financ\w+",
    "hr": r"human resources?|\bhr\b|recruit\w*|\btalent\b",
    "customer": r"customer|call cent\w+|help ?desk",
    "marketing": r"marketing|social media|\bbrand\b",
    "health": r"\bnurs\w*|\bmedical\b|\bclinic\w*|pharmac\w*|care ?giver",
    "education": r"teach\w*|lectur\w*|\btutor\w*|educat\w+",
    "hospitality": r"\bchef\b|\bcook\b|waiter|waitress|barista|hospitality",
    "retail": r"\bretail\b|\bstore\b|cashier|merchandis\w*",
}
_FIELD_RES = {name: re.compile(pattern, re.I) for name, pattern in _FIELDS.items()}

# Words in a job title that say how senior it is, not what the work is
_SENIORITY_WORDS = frozenset(
    "senior junior assistant intern internship trainee graduate apprentice learnership entry level acting deputy".split()
)
_GENERIC_WORDS = _SENIORITY_WORDS | frozenset(
    "manager management officer supervisor lead leader team head of and the a an founder co controller coordinator "
    "specialist consultant agent representative clerk executive director chief general engineer technician analyst "
    "associate principal staff worker department for in at to".split()
)
_ENTRY_RE = re.compile(r"\b(intern(ship)?|junior|graduate|trainee|entry[- ]level|learnership|apprentice(ship)?)\b", re.I)


def fields_of(text: str) -> Set[str]:
    value = text or ""
    found = {name for name, pattern in _FIELD_RES.items() if pattern.search(value)}
    # "Business Developer" is sales, not software
    if "software" in found and not _FIELD_RES["software"].search(re.sub(r"business develop\w*", " ", value, flags=re.I)):
        found.discard("software")
    return found


def is_entry_level(position: str) -> bool:
    return bool(_ENTRY_RE.search(position or ""))


def _words(title: str) -> List[str]:
    return [w.rstrip("s") for w in re.findall(r"[a-z]+", (title or "").lower())]


def _same_work(job_title: str, target: str) -> bool:
    bare_job = [w for w in _words(job_title) if w not in _SENIORITY_WORDS]
    bare_target = [w for w in _words(target) if w not in _SENIORITY_WORDS]
    if bare_job and bare_job == bare_target:
        return True
    if fields_of(job_title) & fields_of(target):
        return True
    core = {w for w in _words(job_title) if w not in _GENERIC_WORDS}
    return bool(core & {w for w in _words(target) if w not in _GENERIC_WORDS})


def _is_generic_title(title: str) -> bool:
    """'Assistant Manager', 'Supervisor': says nothing about the field on its own."""
    return bool(title.strip()) and not fields_of(title) and all(w in _GENERIC_WORDS for w in _words(title))


def relevant_years(jobs: Sequence, position: str, profession: str = "", today: Optional[_dt.date] = None) -> int:
    """Whole years spent in work like `position` (or the profession when no position is given).

    Overlapping jobs are counted once and gaps are not counted. An entry-level position gets no number, and so does
    anything under two years or a resume where no job clearly matches: saying nothing is better than a wrong figure.
    """
    target = (position or "").strip() or (profession or "").strip()
    if not target or is_entry_level(position):
        return 0
    today = today or _dt.date.today()

    matched = [j for j in jobs if _same_work(j.title or "", target)]
    employers = {(j.employer or "").strip().lower() for j in matched} - {""}
    # A promotion chain at one employer: "Quality Controller" -> "Assistant Manager" -> "Production Manager"
    matched += [
        j for j in jobs
        if j not in matched and _is_generic_title(j.title or "") and (j.employer or "").strip().lower() in employers
    ]

    spans: List[Tuple[int, int]] = []
    for job in matched:
        start_year = parse_year(job.start_year)
        if start_year is None:
            continue
        start = start_year * 12 + (parse_month(getattr(job, "start_month", "")) or 1) - 1
        if job.current:
            end = today.year * 12 + today.month - 1
        else:
            end_year = parse_year(job.end_year)
            if end_year is None:
                continue
            end = end_year * 12 + (parse_month(getattr(job, "end_month", "")) or 1) - 1
        if end > start:
            spans.append((start, end))

    months, reached = 0, 0
    for start, end in sorted(spans):
        months += max(0, end - max(start, reached))
        reached = max(reached, end)
    years = min(months // 12, 60)
    return years if years >= 2 else 0


# --------------------------------------------------------------------------- #
#                           claims of a length of time                        #
# --------------------------------------------------------------------------- #

_UNITS = "one two three four five six seven eight nine".split()
_TEENS = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
_NUMBERS = {word: n for n, word in enumerate(_UNITS + _TEENS, 1)}
for _tens, _value in (("twenty", 20), ("thirty", 30), ("forty", 40)):
    _NUMBERS[_tens] = _value
    for _n, _unit in enumerate(_UNITS, 1):
        _NUMBERS[f"{_tens}-{_unit}"] = _NUMBERS[f"{_tens} {_unit}"] = _value + _n

_NUMBER = r"(?:\d{1,2}|" + "|".join(sorted(map(re.escape, _NUMBERS), key=len, reverse=True)) + r")"
_QUANTITY = r"(?:(?:over|more than|nearly|almost|around|some)\s+)?"
_CLAIM_RE = re.compile(
    rf"(?<![A-Za-z0-9])(?P<n>{_NUMBER})\s*\+?[\s-]*(?:years?|yrs?)\b['\u2019]?(?!\s*old)"
    r"|\b(?P<decade>a|one|two|three)\s+decades?\b"
    r"|\b(?P<vague>many|several|numerous|extensive)\s+years\b",
    re.I,
)
_FILLER = frozenset(
    "of in experience professional working work the a an and relevant hands on industry career across as with that "
    "which into to for i have has my".split()
)


def _number(match) -> Optional[int]:
    if match.group("n"):
        word = match.group("n").lower()
        return int(word) if word.isdigit() else _NUMBERS.get(word)
    if match.group("decade"):
        return {"a": 10, "one": 10, "two": 20, "three": 30}[match.group("decade").lower()]
    return None  # "several years"


def _phrase_after(text: str, end: int) -> str:
    return re.split(r"[.;,()\n!?]", text[end:], maxsplit=1)[0]


def _stems(text: str) -> Set[str]:
    words = [w for w in re.findall(r"[a-z]+", text.lower()) if w not in _FILLER]
    return {w[:5] for w in words[:6]}


def _claim_is_backed(source: str, sentence: str, match, years: int, target: str) -> bool:
    number = _number(match)
    if number is None:
        return match.group(0).lower() in source.lower()

    # What the years are said to be IN: "eight years in operations | to careful software work" stops at the bar
    after = re.split(r"\s+(?:to|into|before|after|that|which)\s+", _phrase_after(sentence, match.end()), maxsplit=1)[0]
    wanted = fields_of(target)

    # 1. The number the server worked out, said about this kind of work only
    named = fields_of(sentence)
    if years and number == years and not (named and wanted and not named & wanted):
        return True

    # 2. A figure the resume states itself, said about the same thing it was stated about
    about = _stems(after) or _stems(sentence[: match.start()])
    for stated in _CLAIM_RE.finditer(source):
        if _number(stated) != number:
            continue
        stated_phrase = _phrase_after(source, stated.end())
        if fields_of(after) - fields_of(stated_phrase):
            continue
        if about & _stems(stated_phrase):
            return True
    return False


_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")


def _unbacked_years(source: str, text: str, years: int, target: str) -> List[str]:
    found: List[str] = []
    for sentence in _SENTENCE_RE.split(text):
        for match in _CLAIM_RE.finditer(sentence):
            if not _claim_is_backed(source, sentence, match, years, target):
                found.append(match.group(0))
    return found


# --------------------------------------------------------------------------- #
#                       praise and "I match your advert"                      #
# --------------------------------------------------------------------------- #

_PUFFERY = r"(?:scalable|robust|seamless|complex|cutting[- ]edge|mission[- ]critical|enterprise[- ]grade)"
_PUFFERY_RE = re.compile(rf"\b{_PUFFERY}\b", re.I)
_SELF_GRADING_RE = re.compile(
    r"\b(?:match(?:es|ing)?|meet(?:s|ing)?|align(?:s|ed|ing)? with)\b[^.!?\n]{0,50}\brequirements\b"
    r"|\bdemonstrate[sd]? my ability\b",
    re.I,
)


def problems(source: str, body: str, years: int, target: str) -> List[str]:
    """What is wrong, as instructions the model can follow. Empty when fine."""
    out: List[str] = []
    claims = _unbacked_years(source, body, years, target)
    if claims:
        allowed = (
            f"The only number you may add is {years} years, and only for work like this position."
            if years
            else "State no number of years of your own: years spent in other work are not experience in this field."
        )
        out.append(f'Remove "{claims[0]}": the resume does not back it. {allowed}')
    praise = [w for w in dict.fromkeys(m.group(0).lower() for m in _PUFFERY_RE.finditer(body)) if w not in source.lower()]
    if praise:
        out.append("Remove " + ", ".join(f'"{w}"' for w in praise[:4]) + ": nothing in the resume says so.")
    grading = _SELF_GRADING_RE.search(body)
    if grading:
        out.append(f'Remove "{grading.group(0)}": do not grade yourself against the advert. Describe the work and stop.')
    return out


_WITH_YEARS_RE = re.compile(
    rf",?\s+(?:with|bringing)\s+{_QUANTITY}(?:{_NUMBER})\s*\+?[\s-]*years?['\u2019]?(?:\s+of)?"
    r"(?:\s+(?:professional|relevant|hands-on|industry|combined|solid|practical))*(?:\s+experience)?(?=\s*[,.;!])",
    re.I,
)
# "a robust API", "secure, scalable services": the word goes, the sentence stays
_PUFF_WORD_RE = re.compile(
    rf"(?P<article>\b[Aa]n?\s+)?(?P<comma>,\s*)?\b(?P<word>{_PUFFERY}),?\s+(?:and\s+)?(?=(?P<next>[A-Za-z]))", re.I
)


# ", matching the core requirements of the role." (a tail on a true sentence) and "These projects demonstrate my
# ability to ..." (a whole sentence that only grades itself)
_GRADING_TAIL_RE = re.compile(
    r",\s*(?:which\s+)?(?:match(?:es|ing)|meet(?:s|ing)|align(?:s|ing) with)\b[^.!?\n]{0,50}\brequirements\b[^,.!?\n]*(?=[.!?])", re.I
)
_GRADING_SENTENCE_RE = re.compile(r"(?<![^.!?\n] )\b(?:These|This|Those)\b[^.!?\n]{0,60}\bdemonstrates? my ability\b[^.!?\n]*[.!?][ \t]*", re.I)


def strip_claims(source: str, body: str, years: int, target: str) -> str:
    """Takes unbacked phrases out and keeps the sentence around them."""

    def years_phrase(match) -> str:
        phrase = match.group(0)
        return "" if _unbacked_years(source, phrase, years, target) else phrase

    def praise(match) -> str:
        if match.group("word").lower() in source.lower():
            return match.group(0)
        article = match.group("article")
        if article:
            fixed = "an" if match.group("next").lower() in "aeiou" else "a"
            article = (fixed.capitalize() if article[0] == "A" else fixed) + " "
        # "secure, scalable services" -> "secure services"
        return (article or "") + (" " if match.group("comma") else "")

    # "eight years in senior production and quality roles", when only part of those years were senior
    if not re.search(r"years\s+(?:in|of|as)\s+senior\b", source, re.I):
        body = re.sub(r"(\byears\s+(?:in|of)\s+)senior\s+(?=[\w\s-]{0,60}\b(?:and|roles?)\b)", r"\1", body, flags=re.I)
    body = _PUFF_WORD_RE.sub(praise, _WITH_YEARS_RE.sub(years_phrase, body))
    body = _GRADING_SENTENCE_RE.sub("", _GRADING_TAIL_RE.sub("", body))
    return re.sub(r"[ \t]+(?=\n|$)", "", body)


def drop_unbacked_years(source: str, body: str, years: int, target: str) -> str:
    """The last guarantee: no sentence with an unbacked length of experience leaves the server."""
    paragraphs: List[str] = []
    for paragraph in re.split(r"\n\s*\n", body):
        rows: List[str] = []
        for line in paragraph.split("\n"):
            good = [s for s in _SENTENCE_RE.split(line.strip()) if s and not _unbacked_years(source, s, years, target)]
            if good:
                rows.append(" ".join(good))
        if rows:
            paragraphs.append("\n".join(rows))
    return "\n\n".join(paragraphs).strip()
