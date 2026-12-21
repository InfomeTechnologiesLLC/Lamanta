"""Portal actions: adding people, working on many at once, reminders and the daily report."""
import logging
import math
import uuid
from datetime import time

from django.conf import settings
from django.contrib.auth.decorators import login_required, permission_required
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse, QueryDict
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST

from . import mailer, reports, signup
from .models import Delivery, Event, Registration, Reminder, Zone
from .views import CHECK_IN, PORTAL, api, body, note, person_json

log = logging.getLogger(__name__)


def bad(status=422, **data):
    return JsonResponse(data, status=status)


@api(PORTAL)
@require_POST
def add_person(request):
    data = body(request)
    reg, errors, changes = signup.staff_save(data)
    if errors:
        return bad(errors=errors)
    if data.get("here") and request.user.has_perm(CHECK_IN):
        reg.checked_in_at, reg.checked_in_by, reg.checked_in_desk = timezone.now(), request.user, "Portal"
        reg.save(update_fields=["checked_in_at", "checked_in_by", "checked_in_desk"])
        changes.append("checked in")
    note(request, [reg], ", ".join(changes))
    return JsonResponse(person_json(reg))


@api(PORTAL)
def zones_api(request):
    taken = dict(Registration.objects.order_by().values_list("zone__code").annotate(Count("pk")))
    return JsonResponse({z.code: {"taken": taken.get(z.code, 0), "capacity": z.capacity} for z in Zone.objects.all()})


# ---------- many people at once ----------
def chosen(data):
    """The people ticked, or everyone matching a filter. Returns (pks, error response)."""
    if isinstance(data.get("pks"), list):
        wanted = [pk for pk in data["pks"] if isinstance(pk, int)]
        pks = list(Registration.objects.filter(pk__in=wanted).values_list("pk", flat=True))
    else:
        pks = [p["pk"] for p in reports.filtered(QueryDict(str(data.get("filter", ""))))[0]]
        # Someone may have registered since the page counted, so never act on a different number than staff saw
        if data.get("expect") != len(pks):
            return None, bad(409, error="changed", count=len(pks))
    return (pks, None) if pks else (None, bad(error="nobody"))


def minutes(extra):
    """How long until this many more emails have gone out."""
    waiting = sum(m.objects.filter(email_status=m.EmailStatus.PENDING).count() for m in (Registration, Delivery))
    return math.ceil((waiting + extra) / settings.EMAIL_PER_MINUTE)


@api(PORTAL)
@require_POST
def bulk(request):
    data = body(request)
    pks, error = chosen(data)
    if error:
        return error
    people, action = Registration.objects.filter(pk__in=pks), data.get("action")
    if action == "check":
        return JsonResponse({"count": len(pks), "minutes": minutes(len(pks))})
    if action == "resend":
        people.update(**Registration.queued())
        note(request, people, "Confirmation email sent again")
        return JsonResponse({"count": len(pks)})
    if action == "zone":
        zone = get_object_or_404(Zone, code=data.get("zone"))
        with transaction.atomic():
            moving = list(people.exclude(zone=zone).select_related("zone"))
            for old in {r.zone for r in moving}:
                note(request, [r for r in moving if r.zone == old], f"Zone changed from {old} to {zone}")
            Registration.objects.filter(pk__in=[r.pk for r in moving]).update(
                zone=zone, **(Registration.queued() if data.get("send") else {}))
        return JsonResponse({"count": len(moving)})
    return bad(400, error="unknown_action")


# ---------- reminders ----------
def written(data):
    """An unsaved reminder from the form. Returns (reminder, errors)."""
    text = {k: str(data.get(k) or "").strip() for k in ("subject", "text_en", "text_ar")}
    text["subject"] = " ".join(text["subject"].split())  # a line break here would break the email
    errors = {k: "This can’t be empty" for k in ("subject", "text_en") if not text[k]}
    if len(text["subject"]) > 150:
        errors["subject"] = "Use up to 150 characters"
    errors |= {k: "Use up to 2,000 characters" for k in ("text_en", "text_ar") if len(text[k]) > 2000}
    return Reminder(**text), errors


@api(PORTAL)
@require_POST
def remind(request):
    data = body(request)
    action = data.get("action")
    reminder, errors = written(data)
    if errors:
        return bad(errors=errors)
    if action == "preview":
        return JsonResponse({"html": mailer.as_page(mailer.sample(reminder))})
    if action == "test":
        try:
            validate_email(data.get("to"))
        except ValidationError:
            return bad(errors={"to": "Enter a valid email"})
        msg = mailer.sample(reminder)
        msg.to = [data["to"]]
        return deliver(msg.send)
    if action != "send":
        return bad(400, error="unknown_action")
    try:
        reminder.ref = uuid.UUID(str(data.get("ref")))
    except ValueError:
        return bad(400, error="ref")
    done = Reminder.objects.filter(ref=reminder.ref).first()  # the answer to an earlier click got lost
    if done:
        return JsonResponse({"count": done.deliveries.count()})
    pks, error = chosen(data)
    if error:
        return error
    with transaction.atomic():
        reminder.created_by = request.user
        reminder.save()
        Delivery.objects.bulk_create([Delivery(reminder=reminder, registration_id=pk) for pk in pks], batch_size=500)
        note(request, Registration.objects.filter(pk__in=pks), f"Added to reminder: {reminder.subject}")
    return JsonResponse({"count": len(pks)})


def deliver(send):
    """Send one email now, while staff wait."""
    if not mailer.can_send():
        return bad(503, error="Email isn’t set up on the server yet.")
    try:
        send()
    except Exception as e:
        log.exception("Email sent from the portal failed")
        return bad(502, error=f"The mail server refused it: {str(e)[:200]}")
    return JsonResponse({"ok": True})


@api(PORTAL)
def reminders_api(request):
    if request.method == "POST":
        reminder = get_object_or_404(Reminder, pk=body(request).get("cancel"))
        stopped, _ = reminder.deliveries.filter(email_status=Delivery.EmailStatus.PENDING).delete()
        if stopped:
            Reminder.objects.filter(pk=reminder.pk).update(stopped=stopped)
            note(request, [reminder], f"Stopped with {stopped} not sent")
    status = Delivery.EmailStatus
    rows = Reminder.objects.select_related("created_by").annotate(total=Count("deliveries"), **{
        name: Count("deliveries", filter=Q(deliveries__email_status=value))
        for name, value in (("sent", status.SENT), ("waiting", status.PENDING), ("failed", status.FAILED))})[:50]
    return JsonResponse({"rows": [{
        "pk": r.pk, "subject": r.subject, "by": r.created_by.get_username() if r.created_by else "", "total": r.total + r.stopped,
        "sent": r.sent, "waiting": r.waiting, "failed": r.failed, "stopped": r.stopped,
        "at": timezone.localtime(r.created_at).strftime("%d %b, %H:%M")} for r in rows]})


# ---------- daily report ----------
def schedule(event):
    return {"emails": event.report_emails.split(), "hour": event.report_time.hour, "daily": event.report_daily}


@never_cache
@ensure_csrf_cookie
@login_required
@permission_required(PORTAL, raise_exception=True)
def report(request):
    return render(request, "registration/report.html", {**reports.daily(), "cfg": schedule(Event.current())})


@api(PORTAL)
@require_POST
def report_api(request):
    data, event = body(request), Event.current()
    emails = list(dict.fromkeys(str(data.get("emails", "")).replace(",", " ").replace(";", " ").lower().split()))
    for e in emails:
        try:
            validate_email(e)
        except ValidationError:
            return bad(error=f"{e[:80]} isn’t a valid email.")
    if len(emails) > 20:
        return bad(error="Use up to 20 addresses.")
    if not emails and (data.get("daily") or data.get("action") == "send"):
        return bad(error="Add at least one email.")
    if data.get("action") == "send":
        answer = deliver(lambda: mailer.send_report(emails))
        if answer.status_code == 200:
            note(request, [event], f"Daily report sent to {', '.join(emails)}")
        return answer
    hour = data.get("hour")
    if hour not in range(24):
        return bad(error="Choose a time.")
    now = timezone.localtime()
    event.report_emails, event.report_time, event.report_daily = "\n".join(emails), time(hour), bool(data.get("daily"))
    # Choosing a time that has passed starts tomorrow, rather than sending at once
    event.report_last = now.date() if now.hour >= hour else None
    event.save(update_fields=["report_emails", "report_time", "report_daily", "report_last"])
    note(request, [event], f"Daily report {'on' if event.report_daily else 'off'}, {hour:02d}:00, to {', '.join(emails) or 'nobody'}")
    return JsonResponse(schedule(event))
