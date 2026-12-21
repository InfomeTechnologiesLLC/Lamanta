#!/bin/sh
set -e
python manage.py migrate --noinput
python manage.py createcachetable
python manage.py setup_roles
exec gunicorn config.wsgi --bind 0.0.0.0:8000 --workers 3 --threads 4 --timeout 60 --worker-tmp-dir /dev/shm
