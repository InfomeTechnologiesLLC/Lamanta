import logging
import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections

from registration.mailer import pause_between, send_batch, send_report_due

log = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Send waiting emails and the daily report."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Keep running and send new ones as they arrive")

    def handle(self, loop, **options):
        if not settings.DEBUG and not settings.EMAIL_HOST:
            if not loop:
                raise CommandError("EMAIL_HOST is not set, so nothing was sent.")
            log.error("EMAIL_HOST is not set. Emails will wait in the queue until it is.")
            while True:
                time.sleep(3600)
        if not loop:
            tried = 0
            while sent := send_batch():
                tried += sent
            self.stdout.write(f"Tried {tried} emails" + (". Another sender is busy with the rest." if sent is None else ""))
            return
        report_check = float("-inf")
        while True:
            wait = 3
            try:
                close_old_connections()
                if send_batch():
                    wait = 0
            except Exception:
                log.exception("Could not send emails; trying again in 30 seconds")
                wait = 30
            if time.monotonic() - report_check > 60:  # kept apart from guests' emails, so neither can block the other
                report_check = time.monotonic()
                try:
                    send_report_due()
                except Exception:
                    log.exception("Could not send the daily report; trying again in a minute")
            time.sleep(wait)
