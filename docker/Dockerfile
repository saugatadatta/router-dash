# RouterDash - server mode (built by .github/workflows/docker-image.yml for linux/amd64 and linux/arm64).
# Build context: the repository root  ->  docker build -f docker/Dockerfile .
# the official python image, through Google's copy of Docker Hub (no Docker Hub pull limits on shared builders)
FROM mirror.gcr.io/library/python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ROUTERDASH_SERVER=1 \
    ROUTERDASH_DATA=/data \
    ROUTERDASH_VAULT=/vault \
    ROUTERDASH_PORT=8765 \
    TZ=Asia/Kolkata

RUN apt-get update \
 && apt-get install -y --no-install-recommends tzdata \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
 && useradd --system --uid 10001 --create-home routerdash \
 && mkdir -p /data /vault \
 && chown routerdash:routerdash /data /vault \
 && chmod 700 /vault

COPY routerdash ./routerdash

# Runs as an unprivileged user. A new named volume takes the owner of the folder it is mounted on (set above).
USER routerdash
VOLUME ["/data", "/vault"]
EXPOSE 8765

# Only checks that the web app answers - router trouble is healed inside the app, not by restarting the container.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8765/api/health', timeout=4).status == 200 else 1)"

CMD ["python", "-m", "routerdash"]
