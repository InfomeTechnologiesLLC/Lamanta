"""QR codes and the confirmation email queue."""
import io
import logging
import smtplib
import time
from datetime import timedelta
from email.mime.image import MIMEImage
from functools import lru_cache
from pathlib import Path

import qrcode
from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.template.loader import render_to_string
from django.urls import reverse
from django.utils import timezone
from PIL import Image, ImageDraw

from .models import Delivery, Event, Registration, Zone

log = logging.getLogger(__name__)
SUBJECT = "Registration Confirmed - Lamatna"
RETRY_MINUTES = [1, 5, 15, 60, 180]
MONTHS_EN = "January February March April May June July August September October November December".split()
MONTHS_AR = "يناير فبراير مارس أبريل مايو يونيو يوليو أغسطس سبتمبر أكتوبر نوفمبر ديسمبر".split()
IMAGES = Path(__file__).parent / "email_images"


def first_name(reg):
    """The name for the greeting, starting with a capital however it was typed. "McKay" stays as it is."""
    name = reg.full_name.split()[0]
    return name.capitalize() if name.isupper() and len(name) > 3 else name[:1].upper() + name[1:]


def when(event):
    """Date and time wording in both languages."""
    d, t = event.date, event.start_time
    clock = f"{t.hour % 12 or 12}:{t.minute:02d}"
    return {"day_en": f"{d.day} {MONTHS_EN[d.month - 1]}", "day_ar": f"{d.day} {MONTHS_AR[d.month - 1]}", "year": d.year,
            "time_en": f"{clock} {'AM' if t.hour < 12 else 'PM'}", "time_ar": f"{clock} {'صباحاً' if t.hour < 12 else 'مساءً'}"}


def qr_png(reg):
    code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_H, box_size=16, border=4)
    code.add_data(reg.reg_id)
    code.make(fit=True)
    image = code.make_image().convert("RGB")
    # The centre shows the zone colour; level H error correction covers the hidden modules
    half, mid, draw = (round(code.modules_count * 0.2) | 1) * 8, image.width // 2, ImageDraw.Draw(image)
    draw.rectangle([mid - half, mid - half, mid + half - 1, mid + half - 1], fill="white")
    half -= 8
    draw.rectangle([mid - half, mid - half, mid + half - 1, mid + half - 1], fill=reg.zone.color)
    out = io.BytesIO()
    image.save(out, "PNG", optimize=True)
    return out.getvalue()


@lru_cache
def _file(name):
    return (IMAGES / name).read_bytes()


def build(reg, event, connection=None, reminder=None):
    context = {"reg": reg, "reminder": reminder, "event": event, "first_name": first_name(reg), **when(event),
               "pixel": settings.SITE_URL + reverse("opened", args=[reg.token])}
    msg = EmailMultiAlternatives(reminder.subject if reminder else SUBJECT, render_to_string("registration/email.txt", context),
                                 to=[reg.email], connection=connection)
    msg.attach_alternative(render_to_string("registration/email.html", context), "text/html")
    msg.mixed_subtype = "related"  # keeps the pictures inside the message rather than as attachments
    for cid, data in (("shapes", _file("shapes.png")), ("logo", _file("logo.png")), ("qr", qr_png(reg))):
        part = MIMEImage(data, "png")
        part.add_header("Content-ID", f"<{cid}>")
        part.add_header("Content-Disposition", "inline", filename=f"{cid}.png")
        msg.attach(part)
    return msg


def _due(model, limit, *related):
    return list(model.objects.select_related(*related).filter(
        email_status=model.EmailStatus.PENDING, email_next_at__lte=timezone.now()).order_by("email_next_at")[:limit])


def send_due(limit=50, pause=0):
    """Send waiting emails. Returns how many were tried. Raises if the mail server can't be reached."""
    due = _due(Registration, limit, "zone")
    if not due:  # reminders come after confirmations, in small batches so that new confirmations can cut in
        due = _due(Delivery, min(limit, 10), "registration__zone", "reminder")
    if not due:
        return 0
    event, connection = Event.current(), get_connection()
    connection.open()  # failing here is the server's problem, so no guest loses an attempt
    try:
        for item in due:
            try:
                if isinstance(item, Delivery):
                    build(item.registration, event, connection, item.reminder).send()
                else:
                    build(item, event, connection).send()
            except smtplib.SMTPServerDisconnected:
                raise
            except Exception as e:
                _failed(item, e)
            else:
                item.email_status, item.email_error, item.email_sent_at = item.EmailStatus.SENT, "", timezone.now()
            # update() rather than save(): the row is gone if staff stopped the reminder meanwhile
            type(item).objects.filter(pk=item.pk).update(**{f: getattr(item, f) for f in (
                "email_status", "email_error", "email_sent_at", "email_attempts", "email_next_at")})
            time.sleep(pause)
    finally:
        connection.close()
    return len(due)


def _failed(item, error):
    log.warning("Email for %s failed: %s", getattr(item, "registration", item).reg_id, error)
    item.email_error = str(error)[:300]
    if item.email_attempts >= len(RETRY_MINUTES):
        item.email_status = item.EmailStatus.FAILED
    else:
        item.email_next_at = timezone.now() + timedelta(minutes=RETRY_MINUTES[item.email_attempts])
    item.email_attempts += 1


# ---------- reminders ----------
def reminder_draft(event):
    w = when(event)
    return {"subject": f"Reminder: Lamatna is on {w['day_en']}",
            "text_en": f"Lamatna is on {w['day_en']} from {w['time_en']} at {event.venue_en}.\n\n"
                       "Your QR code is below. Please have it ready to be scanned when you arrive.",
            "text_ar": f"نذكّركم بفعالية لمّتنا يوم {w['day_ar']} ابتداءً من الساعة {w['time_ar']} في {event.venue_ar}.\n\n"
                       "يرجى إبراز رمز QR أعلاه لمسحه عند وصولكم."}


def sample(reminder):
    """The reminder as a made-up guest would get it, for previews and tests."""
    guest = Registration(full_name="Sara Sample", reg_id="LMSAMPLE", email="sara@example.com", zone=Zone.objects.first())
    return build(guest, Event.current(), reminder=reminder)


def as_page(msg):
    """An email's HTML with its pictures inside, to show in a browser."""
    html = msg.alternatives[0][0]
    for part in msg.attachments:
        html = html.replace("cid:" + part["Content-ID"].strip("<>"), "data:image/png;base64," + "".join(part.get_payload().split()))
    return html


def can_send():
    return bool(settings.EMAIL_HOST or settings.DEBUG)


# ---------- daily report ----------
def send_report(to):
    from .reports import daily  # reports imports this module
    context = {**daily(), "link": settings.SITE_URL + reverse("report")}
    msg = EmailMultiAlternatives(f"Lamatna daily summary, {context['day_en']}", render_to_string("registration/report_email.txt", context), to=to)
    msg.attach_alternative(render_to_string("registration/report_email.html", context), "text/html")
    msg.send()


def send_report_due():
    """Send today's report once, after the chosen time, until the event is over."""
    event, now = Event.current(), timezone.localtime()
    if not event or not event.report_daily or not event.report_emails or now.date() > event.date or now.time() < event.report_time:
        return False
    if event.report_last and event.report_last >= now.date():
        return False
    send_report(event.report_emails.split())
    Event.objects.filter(pk=event.pk).update(report_last=now.date())
    return True
