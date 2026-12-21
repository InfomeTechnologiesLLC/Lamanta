FROM python:3.12-slim-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends gcc pkg-config default-libmysqlclient-dev
COPY requirements.txt .
RUN pip wheel --no-cache-dir -w /wheels -r requirements.txt

FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libmariadb3 && rm -rf /var/lib/apt/lists/* && useradd --create-home app
COPY --from=build /wheels /wheels
RUN pip install --no-cache-dir /wheels/* && rm -rf /wheels
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY . .
# Placeholder settings: collecting static files needs none of the real ones
RUN SECRET_KEY=build SITE_URL=http://localhost DB_HOST=x DB_NAME=x DB_USER=x DB_PASSWORD=x EMAIL_FROM=x@localhost \
    python manage.py collectstatic --noinput
USER app
CMD ["sh", "deploy/start.sh"]
