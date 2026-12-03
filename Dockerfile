FROM python:3.12-slim

LABEL org.opencontainers.image.source="https://github.com/wyh/pdf-seal" \
      org.opencontainers.image.description="PDF electronic seal, signature drag-and-drop, and Chinese watermark tool"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PDF_SEAL_DIR=/app/data/seals \
    PDF_SEAL_FONT=/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc

RUN apt-get update && apt-get install -y --no-install-recommends \
    fonts-wqy-zenhei \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml README.md ./
COPY src ./src

RUN pip install --no-cache-dir .

EXPOSE 8765

CMD ["pdf-seal", "serve", "--host", "0.0.0.0", "--port", "8765"]
