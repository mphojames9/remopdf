# backEnd/routers/resume_pdf.py
#
# POST /api/resume/download
#
# Turns the resume's A4 pages (sent as one self-contained HTML document) into a real PDF with
# Chromium's own print engine:
#   * text stays vector text, with the real fonts embedded  -> sharp at any zoom
#   * the PDF is tagged and each line is one text run       -> ATS scanners and the PDF editor read
#                                                              whole lines / sentences, not loose words
#   * file is ~10x smaller than a page screenshot
#
# The endpoint renders HTML that comes from the internet, so the browser is locked down:
# JavaScript is off, and the only network requests allowed are the font/icon CDNs the templates use.
# Anything else (localhost, cloud metadata addresses, other sites) is blocked.

import asyncio
import io
import logging
import sys
import threading
from typing import Optional
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pypdf import PdfReader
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

MAX_HTML_CHARS = 6_000_000   # ~6 MB of HTML + CSS is far more than any resume needs
MAX_PARALLEL_RENDERS = 2     # one Chromium is ~150-250 MB; Render's small plans cannot hold many
WAIT_FOR_SLOT_SECONDS = 15   # past this the frontend gets a 503 and falls back to its own export

_slots = threading.BoundedSemaphore(MAX_PARALLEL_RENDERS)


class ResumePayload(BaseModel):
    html_content: str = Field(..., min_length=20, max_length=MAX_HTML_CHARS)
    # Number of .a4-page elements sent. When given, the PDF must have exactly this many pages,
    # otherwise the request fails (422) and the frontend falls back to its in-browser export.
    expected_pages: Optional[int] = Field(None, ge=1, le=30)


def _route_guard(route):
    """Allow data: URLs and the font CDNs; abort everything else."""
    url = route.request.url
    if url.startswith(("data:", "about:")):
        route.continue_()
        return
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.hostname in ALLOWED_HOSTS:
        route.continue_()
    else:
        route.abort()


def _render_pdf(html: str) -> bytes:
    if sys.platform == "win32":  # local development on Windows
        asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--disable-dev-shm-usage", "--disable-gpu"],  # /dev/shm is tiny on Render
        )
        try:
            context = browser.new_context(
                java_script_enabled=False,   # the page is static; untrusted scripts never run
                service_workers="block",
                viewport={"width": 794, "height": 1123},
            )
            context.route("**/*", _route_guard)
            page = context.new_page()
            page.set_default_timeout(20_000)

            # "screen" so the page looks exactly like the preview (no print-only Tailwind variants).
            page.emulate_media(media="screen")
            page.set_content(html, wait_until="load")

            # Fonts are fetched while the text is laid out; give them a moment to arrive. If a font
            # CDN is slow we still print, the fallback fonts in the CSS stacks take over.
            try:
                page.wait_for_load_state("networkidle", timeout=8_000)
            except PlaywrightTimeout:
                logger.warning("resume_pdf: network not idle after 8s, printing anyway")
            page.wait_for_timeout(250)

            return page.pdf(
                format="A4",
                print_background=True,
                prefer_css_page_size=True,
                margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
                tagged=True,  # structure tags help screen readers and ATS text extraction
            )
        finally:
            browser.close()


@router.post("/download")
def download_resume_pdf(payload: ResumePayload):
    if not _slots.acquire(timeout=WAIT_FOR_SLOT_SECONDS):
        raise HTTPException(status_code=503, detail="PDF engine is busy, please try again.")
    try:
        pdf_bytes = _render_pdf(payload.html_content)
    except Exception:
        logger.exception("resume_pdf: render failed")
        raise HTTPException(status_code=500, detail="The PDF could not be created.")
    finally:
        _slots.release()

    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=500, detail="The PDF could not be created.")

    if payload.expected_pages:
        try:
            pages = len(PdfReader(io.BytesIO(pdf_bytes)).pages)
        except Exception:
            pages = -1
        if pages != payload.expected_pages:
            logger.warning("resume_pdf: expected %s pages, got %s", payload.expected_pages, pages)
            raise HTTPException(status_code=422, detail="Page count did not match the preview.")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="resume.pdf"'},
    )
