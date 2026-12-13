"""Run with:  python -m unittest tests.test_letter_polish   (from the backEnd folder)"""
import unittest

from routers import letter_experience as x
from routers import letter_polish as p

SOURCE = ("RemoPDF, a production web platform, backed by 400+ automated tests. Brings 8 years of operations and ISO 9001 "
          "quality management. Available immediately. Open to remote, hybrid or on-site roles.")


class Polish(unittest.TestCase):
    def test_the_reported_faults(self):
        letter = ("I built RemoPDF, an independent SaaS project, with comprehensive automated tests. My work demonstrates "
                  "practical software development and a focus on quality.\n\nI would welcome an interview.")
        self.assertEqual(
            p.polish(SOURCE, letter),
            "I built RemoPDF, a live web product, with 400+ automated tests.\n\n"
            "I am available immediately and open to remote, hybrid or on-site work. I would welcome an interview.",
        )

    def test_a_good_letter_is_left_alone(self):
        letter = ("RemoPDF is a live product. My experience shows in how carefully I test.\n\n"
                  "I am available immediately and would welcome an interview.")
        self.assertEqual(p.polish(SOURCE, letter), letter)

    def test_nothing_is_added_that_the_resume_does_not_say(self):
        letter = "I built a personal project.\n\nI would welcome an interview."
        self.assertEqual(p.polish("A small tool I wrote.", letter), letter)

    def test_left_out_strengths_are_asked_for_in_a_full_letter_only(self):
        self.assertEqual(len(p.missing(SOURCE, "I build web applications.", True)), 2)
        self.assertEqual(p.missing(SOURCE, "I build web applications.", False), [])

    def test_senior_is_not_stretched_over_all_the_years(self):
        out = x.strip_claims(SOURCE, "I spent eight years in senior production and quality management roles.", 0, "Developer")
        self.assertEqual(out, "I spent eight years in production and quality management roles.")


if __name__ == "__main__":
    unittest.main()
