FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY server/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY . /app

ENV APP_ENV=production \
    OCR_PROVIDER=google \
    HOST=0.0.0.0 \
    PORT=8080

EXPOSE 8080

CMD ["python", "-m", "waitress", "--call", "--host=0.0.0.0", "--port=8080", "server.app:create_app"]
