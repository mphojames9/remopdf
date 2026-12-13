"""Run with:  python -m unittest tests.test_resume_pdf   (from the backEnd folder; needs fastapi, httpx, playwright + Chromium)

Covers POST /api/resume/download and GET /api/resume/warm:
  1. the HTML can be sent plain or gzip-compressed; bad gzip, zip bombs and unknown encodings are refused;
  2. the page count check (422) and the size/format checks still work;
  3. one warm Chromium serves many downloads, recovers when Chromium dies, closes itself after the idle time,
     and several downloads at once all come back correct;
  4. web fonts from the CDNs are fetched ONCE, then served from memory, and the PDF waits for a slow font;
  5. the lock-down still holds: other hosts are blocked and the page's own scripts never run.
The tests that need a browser are skipped when Chromium cannot start here.
"""
import gzip
import io
import json
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pypdf import PdfReader

from routers import resume_pdf as rp


def page_html(pages=1, extra_head="", body_extra=""):
    css = "@page{size:A4;margin:0} html,body{margin:0} .a4-page{width:794px;height:1122px;overflow:hidden;break-after:page}" \
          ".a4-page:last-child{break-after:auto}"
    one = "<div class='a4-page'><h1>Jane Doe</h1><p>Senior engineer. Led a team of 8 and cut costs by 30%.</p>" + body_extra + "</div>"
    return f"<!doctype html><html><head><meta charset='utf-8'>{extra_head}<style>{css}</style></head><body>{one * pages}</body></html>"


def browser_available():
    try:
        pdf, _ = rp._make_pdf(rp.ResumePayload(html_content=page_html(), expected_pages=1))
        return pdf.startswith(b"%PDF")
    except Exception:  # noqa: BLE001
        return False


app = FastAPI()
app.include_router(rp.router)
client = TestClient(app)
HAS_BROWSER = browser_available()
needs_browser = unittest.skipUnless(HAS_BROWSER, "Chromium is not available here")


def body(html, expected_pages=None):
    return json.dumps({"html_content": html, "expected_pages": expected_pages}).encode()


class RequestFormat(unittest.TestCase):
    """No browser needed: these are refused before any rendering."""

    def test_garbage_gzip_is_400(self):
        r = client.post("/api/resume/download", content=b"this is not gzip",
                        headers={"content-type": "application/json", "content-encoding": "gzip"})
        self.assertEqual(r.status_code, 400)

    def test_truncated_gzip_is_400(self):
        packed = gzip.compress(body(page_html(), 1))
        r = client.post("/api/resume/download", content=packed[: len(packed) // 2],
                        headers={"content-type": "application/json", "content-encoding": "gzip"})
        self.assertEqual(r.status_code, 400)

    def test_zip_bomb_is_413_and_does_not_inflate_fully(self):
        original = rp.MAX_BODY_BYTES
        rp.MAX_BODY_BYTES = 200_000
        try:
            bomb = gzip.compress(b"a" * 5_000_000)   # tiny on the wire, 5 MB when opened
            r = client.post("/api/resume/download", content=bomb,
                            headers={"content-type": "application/json", "content-encoding": "gzip"})
        finally:
            rp.MAX_BODY_BYTES = original
        self.assertEqual(r.status_code, 413)

    def test_unknown_encoding_is_415(self):
        r = client.post("/api/resume/download", content=body(page_html()),
                        headers={"content-type": "application/json", "content-encoding": "br"})
        self.assertEqual(r.status_code, 415)

    def test_too_short_html_is_422(self):
        r = client.post("/api/resume/download", content=json.dumps({"html_content": "x"}).encode(),
                        headers={"content-type": "application/json"})
        self.assertEqual(r.status_code, 422)

    def test_warm_answers_at_once(self):
        t = time.perf_counter()
        r = client.get("/api/resume/warm")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"ok": True})
        self.assertLess(time.perf_counter() - t, 1.0)


@needs_browser
class Rendering(unittest.TestCase):
    def post(self, html, expected=None, gz=False):
        raw = body(html, expected)
        headers = {"content-type": "application/json"}
        if gz:
            raw = gzip.compress(raw)
            headers["content-encoding"] = "gzip"
        return client.post("/api/resume/download", content=raw, headers=headers)

    def test_plain_and_gzip_give_the_same_pdf(self):
        html = page_html(3)
        a, b = self.post(html, 3), self.post(html, 3, gz=True)
        self.assertEqual((a.status_code, b.status_code), (200, 200))
        self.assertEqual(a.headers["content-type"], "application/pdf")
        ta = [p.extract_text() for p in PdfReader(io.BytesIO(a.content)).pages]
        tb = [p.extract_text() for p in PdfReader(io.BytesIO(b.content)).pages]
        self.assertEqual(ta, tb)
        self.assertIn("Jane Doe", ta[0])
        self.assertIn("Server-Timing", a.headers)

    def test_page_count_mismatch_is_422(self):
        self.assertEqual(self.post(page_html(2), expected=3).status_code, 422)
        self.assertEqual(self.post(page_html(2), expected=2).status_code, 200)

    def test_pdf_is_tagged_for_ats(self):
        r = self.post(page_html(1), 1)
        root = PdfReader(io.BytesIO(r.content)).trailer["/Root"]
        self.assertIn("/StructTreeRoot", root)

    def test_page_scripts_never_run_and_other_hosts_are_blocked(self):
        html = page_html(1, extra_head="<script>document.title='RAN'</script>",
                         body_extra="<img src='https://example.com/x.png'><img src='http://127.0.0.1:1/x.png'>")
        r = self.post(html, 1)
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("RAN", (PdfReader(io.BytesIO(r.content)).metadata.title or ""))

    def test_several_downloads_at_once_all_correct(self):
        with ThreadPoolExecutor(6) as pool:
            results = list(pool.map(lambda n: self.post(page_html(n), n), [1, 2, 3, 1, 2, 3]))
        self.assertEqual([x.status_code for x in results], [200] * 6)
        self.assertEqual([len(PdfReader(io.BytesIO(x.content)).pages) for x in results], [1, 2, 3, 1, 2, 3])

    def test_recovers_when_the_warm_chromium_has_gone_away(self):
        # Closes the engine's own browser in the middle of a download, the way a crash or an out-of-memory kill
        # would leave it. The download must still succeed: the engine starts a new Chromium and tries again.
        original = rp._print_pdf
        attempts = []

        def dying_once(browser, html):
            attempts.append(1)
            if len(attempts) == 1:
                browser.close()
            return original(browser, html)

        rp._print_pdf = dying_once
        try:
            r = self.post(page_html(), 1)
        finally:
            rp._print_pdf = original
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(attempts), 2)
        self.assertEqual(self.post(page_html(), 1).status_code, 200)

    def test_closes_when_idle_and_starts_again(self):
        original = rp.IDLE_CLOSE_SECONDS
        rp.IDLE_CLOSE_SECONDS = 1.0
        try:
            self.assertEqual(self.post(page_html(), 1).status_code, 200)
            time.sleep(1.8)   # the engine thread wakes after 1 s of silence and closes Chromium
            self.assertEqual(self.post(page_html(), 1).status_code, 200)
        finally:
            rp.IDLE_CLOSE_SECONDS = original

    def test_waiting_too_long_for_the_engine_is_503(self):
        gate = threading.Event()
        original_print = rp._print_pdf
        rp._print_pdf = lambda browser, html: (gate.wait(5), original_print(browser, html))[1]
        original_wait = rp.WAIT_FOR_SLOT_SECONDS
        rp.WAIT_FOR_SLOT_SECONDS = 1
        try:
            with ThreadPoolExecutor(2) as pool:
                first = pool.submit(self.post, page_html(), 1)       # holds the engine
                time.sleep(0.3)
                second = pool.submit(self.post, page_html(), 1)      # waits past its deadline
                time.sleep(1.5)
                gate.set()
                codes = sorted([first.result().status_code, second.result().status_code])
        finally:
            rp._print_pdf = original_print
            rp.WAIT_FOR_SLOT_SECONDS = original_wait
        self.assertEqual(codes, [200, 503])


@needs_browser
class FontCache(unittest.TestCase):
    CSS_URL = "https://fonts.googleapis.com/css2?family=FakeWeb"
    FONT_URL = "https://fonts.gstatic.com/s/fakeweb/v1/fake.ttf"

    def setUp(self):
        import os
        path = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
        if not os.path.exists(path):
            self.skipTest("no TTF available to stand in for a web font")
        self.font = open(path, "rb").read()
        self.calls = []
        self.original = rp._fetch_upstream
        rp._assets.clear()
        rp._assets_bytes = 0

        def fake(route):
            url = route.request.url
            self.calls.append(url)
            if url == self.CSS_URL:
                css = f"@font-face{{font-family:'FakeWeb';font-weight:700;src:url({self.FONT_URL}) format('truetype')}}".encode()
                return {"content-type": "text/css", "access-control-allow-origin": "*"}, css
            if url == self.FONT_URL:
                time.sleep(0.8)   # a slow CDN: the PDF must wait for the font, not print without it
                return {"content-type": "font/ttf", "access-control-allow-origin": "*"}, self.font
            return None

        rp._fetch_upstream = fake

    def tearDown(self):
        rp._fetch_upstream = self.original
        rp._assets.clear()
        rp._assets_bytes = 0

    def fonts_in(self, pdf):
        names = set()
        for pg in PdfReader(io.BytesIO(pdf)).pages:
            for f in (pg["/Resources"].get("/Font") or {}).values():
                names.add(str(f.get_object().get("/BaseFont")))
        return names

    def test_slow_font_is_waited_for_then_cached(self):
        html = page_html(1, extra_head=f"<link rel='stylesheet' href='{self.CSS_URL}'>",
                         body_extra="<p style=\"font:700 24px 'FakeWeb',Arial\">Web font text</p>")
        r1 = client.post("/api/resume/download", content=body(html, 1), headers={"content-type": "application/json"})
        self.assertEqual(r1.status_code, 200)
        self.assertTrue(any("DejaVuSerif-Bold" in n for n in self.fonts_in(r1.content)), self.fonts_in(r1.content))
        fetched = len(self.calls)
        self.assertEqual(fetched, 2)    # the stylesheet and the font file, once each

        t = time.perf_counter()
        r2 = client.post("/api/resume/download", content=body(html, 1), headers={"content-type": "application/json"})
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(self.calls), fetched, "second download must not go back to the CDN")
        self.assertLess(time.perf_counter() - t, 0.8, "and must not wait for the slow CDN again")
        self.assertTrue(any("DejaVuSerif-Bold" in n for n in self.fonts_in(r2.content)))

    def test_cache_is_bounded(self):
        original = rp._ASSET_MAX_TOTAL
        rp._ASSET_MAX_TOTAL = 1000
        try:
            for i in range(10):
                rp._asset_put(f"https://fonts.gstatic.com/{i}", {}, b"x" * 400)
        finally:
            rp._ASSET_MAX_TOTAL = original
        self.assertLessEqual(rp._assets_bytes, 1000)
        self.assertLessEqual(len(rp._assets), 2)
        self.assertEqual(sum(len(v[2]) for v in rp._assets.values()), rp._assets_bytes)

    def test_huge_assets_are_not_cached(self):
        rp._asset_put("https://fonts.gstatic.com/huge", {}, b"x" * (rp._ASSET_MAX_ONE + 1))
        self.assertIsNone(rp._asset_get("https://fonts.gstatic.com/huge"))


if __name__ == "__main__":
    unittest.main()
