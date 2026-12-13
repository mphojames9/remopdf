"""Run with:  python -m unittest tests.test_letter_experience   (from the backEnd folder)

The report: a resume with factory management (2014-2022) and software work (2024 on) produced "a Full-Stack Software
Engineer with twelve years of experience".
"""
import datetime as dt
import json
import unittest
from unittest import mock

from routers import letter_experience as x
from routers import writing_ai as w

TODAY = dt.date(2026, 12, 12)
SOFTWARE = "Full-Stack Software Engineer"


def job(title, employer, start, end="", current=False, start_month="", end_month="", achievements=""):
    return w.LetterJob(title=title, employer=employer, start_year=start, end_year=end, current=current,
                       start_month=start_month, end_month=end_month, achievements=achievements)


JOBS = [
    job("Founder and Full-Stack Developer", "RemoPDF", "2025", current=True, start_month="Dec",
        achievements="Built a Dockerised FastAPI service\nBuilt an Express and MongoDB API"),
    job("Web Developer Intern", "Sandtech", "2024", "2024", start_month="Oct", end_month="Nov"),
    job("Senior Production Manager", "Beekman Super Canopies", "2017", "2022"),
    job("Assistant Manager", "Beekman Super Canopies", "2016", "2017"),
    job("Quality Controller", "Beekman Super Canopies", "2014", "2016"),
]
SOURCE = ("Full-Stack Software Engineer. Brings 8 years of operations and ISO 9001 quality management, including leading "
          "teams. Built a Dockerised FastAPI service. Express and MongoDB API.")


class Years(unittest.TestCase):
    def test_only_work_in_the_same_field_counts(self):
        self.assertEqual(x.relevant_years(JOBS, "Software Developer", SOFTWARE, TODAY), 0)  # about 14 months
        self.assertEqual(x.relevant_years(JOBS, "", SOFTWARE, TODAY), 0)
        self.assertEqual(x.relevant_years(JOBS, "Operations Manager", SOFTWARE, TODAY), 8)  # the whole promotion chain

    def test_entry_level_positions_get_no_number(self):
        self.assertEqual(x.relevant_years(JOBS, "Junior Software Developer / Full-Stack Developer Intern", SOFTWARE, TODAY), 0)
        self.assertEqual(x.relevant_years(JOBS, "Junior Production Manager", SOFTWARE, TODAY), 0)

    def test_gaps_and_overlaps(self):
        jobs = [job("Developer", "A", "2014", "2017"), job("Developer", "B", "2016", "2018"), job("Developer", "C", "2024", "2026")]
        self.assertEqual(x.relevant_years(jobs, "Developer", "", TODAY), 6)


class Claims(unittest.TestCase):
    def bad(self, text, years=0, target="Software Developer"):
        return x.problems(SOURCE, text, years, target)

    def test_the_reported_sentence(self):
        for number in ("twelve", "12", "over ten", "eight", "a decade of"):
            said = "a decade" if number == "a decade of" else f"{number} years"
            self.assertTrue(self.bad(f"As a Full-Stack Software Engineer with {said} of experience, I build web applications."), number)

    def test_the_resume_s_own_figure_keeps_its_field(self):
        self.assertEqual(self.bad("I bring eight years in operations and quality management to careful software work."), [])
        self.assertTrue(self.bad("I bring eight years of software and quality work."))

    def test_the_phrase_goes_and_the_sentence_stays(self):
        out = x.strip_claims(SOURCE, "As a Full-Stack Software Engineer with twelve years of experience, I have built "
                                     "complex web applications and secure, scalable services with a robust API.", 0, "Software Developer")
        self.assertEqual(out, "As a Full-Stack Software Engineer, I have built web applications and secure services with an API.")

    def test_self_grading_lines_are_removed(self):
        out = x.strip_claims(SOURCE, "I use React, matching the core technical requirements of the role. I built an API. "
                                     "These projects demonstrate my ability to work with existing codebases.", 0, "Developer")
        self.assertEqual(out, "I use React. I built an API.")

    def test_grading_yourself_is_sent_back(self):
        self.assertTrue(self.bad("I use React, matching the core technical requirements of the role."))


class Route(unittest.TestCase):
    def setUp(self):
        w._cache.clear()
        for name, value in (("_bearer_pass", "pass"), ("_rate_limited", False), ("require_access", None), ("_spend", None)):
            patcher = mock.patch.object(w, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def request(self):
        return w.CoverLetterRequest(
            resume=w.LetterResume(profession=SOFTWARE, summary=SOURCE, jobs=JOBS),
            job_title="Junior Software Developer", company="Aflu Med Healthcare", years_experience=12, fresh=True,
        )

    def test_the_prompt_never_gets_the_career_total(self):
        prompt = w.build_letter_messages(self.request())[1]["content"]
        self.assertNotIn("Years of relevant experience", prompt)
        self.assertNotIn("12", prompt)
        self.assertIn("ENTRY-LEVEL POSITION", prompt)
        self.assertIn("Express and MongoDB API", prompt)

    def test_a_model_that_insists_is_still_stopped(self):
        lie = ("I am applying for the Junior Software Developer position at Aflu Med Healthcare. As a Full-Stack Software "
               "Engineer with twelve years of experience, I build web applications. I have spent twelve years writing software.\n\n"
               "At RemoPDF I built a Dockerised FastAPI service and an Express and MongoDB API, and I would welcome an "
               "interview about the Junior Software Developer position.")
        with mock.patch.object(w, "call_groq_letter", return_value=json.dumps({"body": lie})):
            body = w.cover_letter(self.request(), mock.Mock())["body"]
        self.assertNotIn("twelve", body)
        self.assertIn("As a Full-Stack Software Engineer, I build web applications.", body)
        self.assertIn("Express and MongoDB API", body)



class Length(unittest.TestCase):
    def request(self, **extra):
        return w.CoverLetterRequest(resume=w.LetterResume(profession=SOFTWARE, summary=SOURCE, jobs=JOBS), **extra)

    def test_full_by_default_and_short_on_request(self):
        self.assertIn("LENGTH: full", w.build_letter_messages(self.request())[1]["content"])
        self.assertIn("LENGTH: short", w.build_letter_messages(self.request(length="short"))[1]["content"])

    def test_the_wrong_length_is_sent_back_but_a_thin_resume_is_not_stretched(self):
        self.assertTrue(w._length_problem("short", "word " * 400, ""))
        self.assertTrue(w._length_problem("full", "word " * 150, "fact " * 400))
        self.assertEqual(w._length_problem("full", "word " * 150, "fact " * 40), [])


if __name__ == "__main__":
    unittest.main()
