# backEnd/routers/resume_pdf.py
#
# POST /api/resume/download   (GET /api/resume/warm starts the PDF engine ahead of time)
#
# Turns the resume's A4 pages (sent as one self-contained HTML document) into a real PDF with
# Chromium's own print engine:
#   * text stays vector text, with the real fonts embedded  -> sharp at any zoom
#   * the PDF is tagged and each line is one text run       -> ATS scanners and the PDF editor read
#                                                              whole lines / sentences, not loose words
#   * file is ~10x smaller than a page screenshot
#
# Speed (nothing here changes how the PDF looks):
#   * ONE warm Chromium is kept between downloads (it used to be launched, and thrown away, for every
#     download: 1-3 s on Render's small plans). It is closed after RESUME_PDF_IDLE_SECONDS of silence
#     (default 180) to give the memory back; set it to 0 to get the old launch-per-download behaviour.
#   * the font / icon files from the CDNs are kept in memory after the first download, so later downloads
#     do not wait for fonts.googleapis.com / gstatic / cdnjs again.
#   * the page is printed the moment its fonts are ready (document.fonts.ready) instead of after fixed
#     "network idle" + 250 ms sleeps.
#   * the request body may be gzip-compressed by the browser (Content-Encoding: gzip): the HTML + CSS is
#     mostly repeated text, so it uploads several times faster on a slow connection.
#
# The endpoint renders HTML that comes from the internet, so the browser is locked down:
# JavaScript is off for the page, and the only network requests allowed are the font/icon CDNs the
# templates use. Anything else (localhost, cloud metadata addresses, other sites) is blocked.

import asyncio
import io
import logging
import os
import queue
import sys
import threading
import time
import zlib
from concurrent.futures import Future
from concurrent.futures import TimeoutError as FutureTimeout
from typing import Dict, Optional, Tuple
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError
from pypdf import PdfReader
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

logger = logging.getLogger("resume_pdf")

router = APIRouter(prefix="/api/resume", tags=["Resume PDF"])

# Hosts the page may load fonts / icon fonts from. Keep in step with frontEnd/index.html.
ALLOWED_HOSTS = {
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "cdnjs.cloudflare.com",
}

MAX_HTML_CHARS = 6_000_000     # ~6 MB of HTML + CSS is far more than any resume needs
MAX_BODY_BYTES = 24_000_000    # the same limit in bytes of the request body (UTF-8 is up to 4 bytes a char)
WAIT_FOR_SLOT_SECONDS = 15     # past this the frontend gets a 503 and falls back to its own export
RENDER_BUDGET_SECONDS = 60     # hard stop for one render once it has started
FONT_WAIT_MS = 8_000           # how long to wait for web fonts before printing with the fallback fonts

# Seconds a warm Chromium may sit idle before it is closed. 0 = close after every download (old behaviour).
IDLE_CLOSE_SECONDS = float(os.getenv("RESUME_PDF_IDLE_SECONDS", "180"))

CHROMIUM_ARGS = ["--disable-dev-shm-usage", "--disable-gpu"]  # /dev/shm is tiny on Render


class ResumePayload(BaseModel):
    html_content: str = Field(..., min_length=20, max_length=MAX_HTML_CHARS)
    # Number of .a4-page elements sent. When given, the PDF must have exactly this many pages,
    # otherwise the request fails (422) and the frontend falls back to its in-browser export.
    expected_pages: Optional[int] = Field(None, ge=1, le=30)


# --------------------------------------------------------------------------------------------------
# Font / icon cache. Only the worker thread touches it (route handlers run on that thread), so no lock.
# --------------------------------------------------------------------------------------------------
_ASSET_TTL_SECONDS = 6 * 3600
_ASSET_MAX_ONE = 6_000_000       # a single font file / stylesheet bigger than this is never cached
_ASSET_MAX_TOTAL = 48_000_000    # oldest entries are dropped past this
_assets: Dict[str, Tuple[float, Dict[str, str], bytes]] = {}
_assets_bytes = 0


def _asset_get(url: str) -> Optional[Tuple[Dict[str, str], bytes]]:
    global _assets_bytes
    hit = _assets.get(url)
    if not hit:
        return None
    stored_at, headers, body = hit
    if time.monotonic() - stored_at > _ASSET_TTL_SECONDS:
        _assets.pop(url, None)
        _assets_bytes -= len(body)
        return None
    return headers, body


def _asset_put(url: str, headers: Dict[str, str], body: bytes) -> None:
    global _assets_bytes
    if len(body) > _ASSET_MAX_ONE:
        return
    old = _assets.pop(url, None)
    if old:
        _assets_bytes -= len(old[2])
    _assets[url] = (time.monotonic(), headers, body)
    _assets_bytes += len(body)
    while _assets_bytes > _ASSET_MAX_TOTAL and _assets:       # dicts keep insertion order: oldest first
        oldest = next(iter(_assets))
        _assets_bytes -= len(_assets.pop(oldest)[2])


def _fetch_upstream(route) -> Optional[Tuple[Dict[str, str], bytes]]:
    """Downloads an allowed asset once. Redirects are not followed here (the browser follows them itself,
    through the route guard again), and anything but a plain 200 is left to the browser."""
    try:
        resp = route.fetch(max_redirects=0, timeout=8_000)
        if resp.status != 200:
            return None
        body = resp.body()
        headers = {
            "content-type": resp.headers.get("content-type", "application/octet-stream"),
            "access-control-allow-origin": "*",   # the page has no origin; fonts need CORS to load
            "cache-control": "public, max-age=3600",
        }
        return headers, body
    except Exception as exc:  # noqa: BLE001 - any failure just means "let the browser try"
        logger.warning("resume_pdf: could not pre-fetch %s (%s)", route.request.url, exc)
        return None


def _route_guard(route):
    """Allow data: URLs and the font CDNs (served from memory after the first time); abort everything else."""
    url = route.request.url
    if url.startswith(("data:", "about:")):
        route.continue_()
        return
    parsed = urlparse(url)
    if not (parsed.scheme == "https" and parsed.hostname in ALLOWED_HOSTS):
        route.abort()
        return
    if route.request.method != "GET":
        route.continue_()
        return

    hit = _asset_get(url)
    if hit is None:
        hit = _fetch_upstream(route)
        if hit is None:
            route.continue_()
            return
        _asset_put(url, hit[0], hit[1])
    headers, body = hit
    route.fulfill(status=200, headers=headers, body=body)


# --------------------------------------------------------------------------------------------------
# The engine: one thread owns Playwright and a warm Chromium. (Playwright's sync API may only be used from
# the thread that started it, and FastAPI answers requests from a pool of threads, so everything that
# touches the browser is sent to this thread through a queue.)
# --------------------------------------------------------------------------------------------------
class EngineBusy(Exception):
    """The engine did not get to the job before its deadline."""


# Runs inside the page, but it is OUR code (page.evaluate), not the resume's: the resume's own scripts
# stay switched off. Forces layout first so every font the text needs has been requested, then waits for
# them, with a cap so a dead CDN cannot hang the download.
_FONTS_READY_JS = """(maxMs) => {
  void document.body.offsetHeight;
  return Promise.race([
    document.fonts.ready.then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), maxMs)),
  ]);
}"""


def _wait_for_fonts(page) -> None:
    try:
        ready = page.evaluate(_FONTS_READY_JS, FONT_WAIT_MS)
        if not ready:
            logger.warning("resume_pdf: fonts not ready after %s ms, printing anyway", FONT_WAIT_MS)
        return
    except Exception:  # noqa: BLE001 - e.g. the page is unusual; use the older, slower wait
        logger.exception("resume_pdf: font wait failed, using the network-idle wait")
    try:
        page.wait_for_load_state("networkidle", timeout=8_000)
    except PlaywrightTimeout:
        logger.warning("resume_pdf: network not idle after 8s, printing anyway")
    page.wait_for_timeout(250)


def _print_pdf(browser, html: str) -> bytes:
    # A fresh context per download keeps one person's page away from the next one's (cookies, cache, ...).
    context = browser.new_context(
        java_script_enabled=False,   # the page is static; untrusted scripts never run
        service_workers="block",
        viewport={"width": 794, "height": 1123},
    )
    try:
        context.route("**/*", _route_guard)
        page = context.new_page()
        page.set_default_timeout(20_000)

        # "screen" so the page looks exactly like the preview (no print-only Tailwind variants).
        page.emulate_media(media="screen")
        page.set_content(html, wait_until="load")
        _wait_for_fonts(page)

        return page.pdf(
            format="A4",
            print_background=True,
            prefer_css_page_size=True,
            margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
            tagged=True,  # structure tags help screen readers and ATS text extraction
        )
    finally:
        try:
            context.close()
        except Exception:  # noqa: BLE001 - the browser may already be gone
            pass


class _PdfEngine:
    def __init__(self) -> None:
        self._jobs: "queue.Queue[tuple]" = queue.Queue()
        self._thread: Optional[threading.Thread] = None
        self._start_lock = threading.Lock()

    def _submit(self, kind: str, html: Optional[str], deadline: Optional[float]) -> Future:
        with self._start_lock:
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name="resume-pdf-engine", daemon=True)
                self._thread.start()
        fut: Future = Future()
        self._jobs.put((kind, html, deadline, fut))
        return fut

    def warm(self) -> None:
        """Start Chromium in the background (no waiting) so the next download does not pay for the launch."""
        self._submit("warm", None, None)

    def render(self, html: str, deadline: float) -> Future:
        return self._submit("render", html, deadline)

    # ---- worker thread ----
    def _run(self) -> None:
        if sys.platform == "win32":  # local development on Windows
            asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

        pw = None
        browser = None

        def shut_down() -> None:
            nonlocal pw, browser
            for closer in ((browser.close if browser else None), (pw.stop if pw else None)):
                if closer:
                    try:
                        closer()
                    except Exception:  # noqa: BLE001
                        pass
            pw = None
            browser = None

        while True:
            idle_for = IDLE_CLOSE_SECONDS if pw is not None else None
            try:
                kind, html, deadline, fut = self._jobs.get(timeout=idle_for)
            except queue.Empty:
                logger.info("resume_pdf: idle, closing Chromium")
                shut_down()
                continue
            if not fut.set_running_or_notify_cancel():
                continue
            if kind == "render" and deadline is not None and time.monotonic() > deadline:
                fut.set_exception(EngineBusy("PDF engine is busy"))
                continue
            result = None
            failure: Optional[Exception] = None
            for attempt in (1, 2):
                try:
                    if pw is None:
                        pw = sync_playwright().start()
                    if browser is None or not browser.is_connected():
                        started = time.perf_counter()
                        browser = pw.chromium.launch(headless=True, args=CHROMIUM_ARGS)
                        logger.info("resume_pdf: Chromium launched in %.2fs", time.perf_counter() - started)
                    result = True if kind == "warm" else _print_pdf(browser, html)
                    failure = None
                    break
                except Exception as exc:  # noqa: BLE001 - hand the error to the request, then start clean
                    shut_down()
                    failure = exc
                    # A warm Chromium that died while idle (e.g. the host ran out of memory) only shows it when
                    # it is used: try once more on a fresh one rather than failing the download.
                    died = (isinstance(exc, PlaywrightError) and not isinstance(exc, PlaywrightTimeout)
                            and "closed" in str(exc).lower())
                    if attempt == 1 and died:
                        logger.warning("resume_pdf: Chromium had gone away, starting a new one")
                        continue
                    logger.exception("resume_pdf: job failed")
                    break
            if failure is not None:
                fut.set_exception(failure)
                continue
            fut.set_result(result)
            if IDLE_CLOSE_SECONDS <= 0:
                shut_down()


_engine = _PdfEngine()


# --------------------------------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------------------------------
async def _read_payload(request: Request) -> ResumePayload:
    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="The resume is too large.")

    encoding = request.headers.get("content-encoding", "").strip().lower()
    if encoding in ("gzip", "x-gzip"):
        try:
            inflater = zlib.decompressobj(16 + zlib.MAX_WBITS)
            raw = inflater.decompress(raw, MAX_BODY_BYTES + 1)   # capped: a zip bomb cannot eat the memory
            complete = inflater.eof
        except zlib.error:
            raise HTTPException(status_code=400, detail="The request body is not valid gzip.")
        if len(raw) > MAX_BODY_BYTES or inflater.unconsumed_tail:
            raise HTTPException(status_code=413, detail="The resume is too large.")
        if not complete:
            raise HTTPException(status_code=400, detail="The request body is not valid gzip.")
    elif encoding not in ("", "identity"):
        raise HTTPException(status_code=415, detail="Unsupported Content-Encoding.")

    try:
        return ResumePayload.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(status_code=422, detail="Invalid resume payload.")


def _make_pdf(payload: ResumePayload) -> Tuple[bytes, float]:
    started = time.perf_counter()
    fut = _engine.render(payload.html_content, time.monotonic() + WAIT_FOR_SLOT_SECONDS)
    try:
        pdf_bytes = fut.result(timeout=WAIT_FOR_SLOT_SECONDS + RENDER_BUDGET_SECONDS)
    except EngineBusy:
        raise HTTPException(status_code=503, detail="PDF engine is busy, please try again.")
    except FutureTimeout:
        logger.error("resume_pdf: render did not finish in time")
        raise HTTPException(status_code=500, detail="The PDF could not be created.")
    except Exception:  # noqa: BLE001 - already logged by the engine
        raise HTTPException(status_code=500, detail="The PDF could not be created.")

    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=500, detail="The PDF could not be created.")

    if payload.expected_pages:
        try:
            pages = len(PdfReader(io.BytesIO(pdf_bytes)).pages)
        except Exception:  # noqa: BLE001
            pages = -1
        if pages != payload.expected_pages:
            logger.warning("resume_pdf: expected %s pages, got %s", payload.expected_pages, pages)
            raise HTTPException(status_code=422, detail="Page count did not match the preview.")

    return pdf_bytes, (time.perf_counter() - started) * 1000


@router.get("/warm")
def warm_pdf_engine():
    """Called by the resume builder when the preview opens: wakes this server and starts Chromium, so the
    Download button does not wait for either."""
    _engine.warm()
    return {"ok": True}


@router.post("/download")
async def download_resume_pdf(request: Request):
    payload = await _read_payload(request)
    pdf_bytes, took_ms = await run_in_threadpool(_make_pdf, payload)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="resume.pdf"',
            "Server-Timing": f"pdf;dur={took_ms:.0f}",
        },
    )
