# Use the official Playwright Python image which contains all system dependencies
FROM mcr.microsoft.com/playwright/python:v1.45.0-jammy

WORKDIR /app

# System library required by pyzbar (QR code scanning in routers/tools.py).
# The pyzbar pip package is only a wrapper and fails at import without it.
# fonts-noto-core: the PDF export (routers/resume_pdf.py) prints with Chromium, which falls back to installed fonts
# for letters the template's own font lacks. This adds Arabic, Hebrew, Greek, Cyrillic, Thai, Devanagari and more,
# so names in those scripts print as real text instead of empty boxes. (Chinese, Japanese and Korean are already
# covered by the fonts the Playwright base image ships.)
RUN apt-get update \
    && apt-get install -y --no-install-recommends libzbar0 fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

# Copy your requirements file and install Python packages
# (Make sure requirements.txt pins playwright==1.45.0 to match this image)
COPY backEnd/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of your application code into the container
COPY . .

# Expose the default Render port
EXPOSE 10000

# Run your application.
# --app-dir puts /app/backEnd on the import path, so main.py can do
# "from routers.editor import ..." exactly like it does when run locally.
CMD ["uvicorn", "main:app", "--app-dir", "backEnd", "--host", "0.0.0.0", "--port", "10000"]
