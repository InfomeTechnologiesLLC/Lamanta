"""Portal actions: adding people, working on many at once, reminders and the daily report."""
import logging
import math
import re
import uuid
from datetime import date, datetime, time

from django.conf import settings
from django.contrib.admin.models import LogEntry
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.decorators import login_required, permission_required
from django.contrib.auth.models import Group, User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse, QueryDict
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST

from . import mailer, reports, signup
from .management.commands.setup_roles import ROLES
from .models import Delivery, Event, Registration, Reminder, Zone
from .views import CHECK_IN, PORTAL, SETTINGS, api, body, note, person_json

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


# ---------- settings ----------
DOMAIN = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$")


def settings_json(event):
    taken = dict(Registration.objects.order_by().values_list("zone").annotate(n=Count("pk")))
    log = LogEntry.objects.filter(content_type=ContentType.objects.get_for_model(Event), object_id=str(event.pk),
                                  change_message__startswith="Settings: ").select_related("user")[:12]
    return {
        "open": event.registration_open, "date": event.date.isoformat(), "time": event.start_time.strftime("%H:%M"),
        "venue_en": event.venue_en, "venue_ar": event.venue_ar, "domains": "\n".join(sorted(event.domains())),
        "zones": [{"id": z.code, "en": z.name_en, "ar": z.name_ar, "hex": z.color, "capacity": z.capacity, "public": z.public,
                   "taken": taken.get(z.pk, 0)} for z in Zone.objects.all()],
        "history": [{"what": e.change_message.removeprefix("Settings: "), "who": e.user.get_username(),
                     "at": timezone.localtime(e.action_time).strftime("%d %b, %H:%M")} for e in log]}


def _text(data, key, size):
    value = re.sub(r"\s+", " ", str(data.get(key) or "")).strip()
    return value if 0 < len(value) <= size else None


def _event_fields(data):
    out, errors = {}, {}
    try:
        out["date"] = date.fromisoformat(str(data.get("date")))
    except ValueError:
        errors["date"] = "Choose a date."
    try:
        out["start_time"] = datetime.strptime(str(data.get("time")), "%H:%M").time()
    except ValueError:
        errors["time"] = "Choose a time."
    for key, label in (("venue_en", "English"), ("venue_ar", "Arabic")):
        out[key] = _text(data, key, 120)
        if out[key] is None:
            errors[key] = f"Enter the venue in {label}."
    domains = [d.strip().lower().lstrip("@") for d in str(data.get("domains") or "").replace(",", "\n").split()]
    wrong = [d for d in domains if not DOMAIN.match(d)]
    if wrong:
        errors["domains"] = f"{wrong[0][:60]} isn’t a domain. Write it like dmt.gov.ae."
    out["allowed_domains"] = "\n".join(dict.fromkeys(domains))
    return out, errors


def _zone_fields(rows, zones, taken):
    """rows: what the form sent. Returns (changes per zone, errors per zone)."""
    sent = {str(r.get("id")): r for r in rows if isinstance(r, dict)}
    changes, errors = {}, {}
    for z in zones:
        r = sent.get(z.code)
        if r is None:
            continue
        en, ar, problem = _text(r, "en", 60), _text(r, "ar", 60), ""
        seats = str(r.get("capacity") if r.get("capacity") is not None else "").strip()
        capacity = int(seats) if seats.isdigit() else None
        if en is None or ar is None:
            problem = "Enter the name in English and Arabic."
        elif seats and (capacity is None or not 1 <= capacity <= 100000):
            problem = "Seats must be a whole number, or empty for no limit."
        elif capacity is not None and capacity < taken.get(z.pk, 0):
            problem = f"{taken[z.pk]:,} people already have seats here, so it can’t be fewer than that."
        if problem:
            errors[z.code] = problem
        else:
            changes[z] = {"name_en": en, "name_ar": ar, "capacity": capacity, "public": bool(r.get("public"))}
    public = [z for z in zones if changes.get(z, {"public": z.public})["public"]]
    if not public and not errors:
        errors["form"] = "Guests need at least one zone they can choose."
    return changes, errors


@api(SETTINGS)
def settings_api(request):
    event = Event.current()
    if request.method != "POST":
        return JsonResponse(settings_json(event))
    data, action = body(request), body(request).get("action")
    with transaction.atomic():
        event = Event.objects.select_for_update().get(pk=event.pk)
        if action == "open":
            event.registration_open = bool(data.get("open"))
            event.save(update_fields=["registration_open"])
            said = ["Registration opened" if event.registration_open else "Registration closed"]
        elif action == "event":
            fields, errors = _event_fields(data)
            if errors:
                return bad(errors=errors)
            labels = {"date": "Date", "start_time": "Time", "venue_en": "Venue", "venue_ar": "Arabic venue", "allowed_domains": "Email domains"}
            said = [f"{labels[k]}: {getattr(event, k) or 'any'} → {v or 'any'}" for k, v in fields.items() if getattr(event, k) != v]
            for k, v in fields.items():
                setattr(event, k, v)
            event.save(update_fields=list(fields))
        elif action == "zones":
            zones = list(Zone.objects.select_for_update())
            taken = dict(Registration.objects.order_by().values_list("zone").annotate(n=Count("pk")))
            changes, errors = _zone_fields(data.get("zones") if isinstance(data.get("zones"), list) else [], zones, taken)
            if errors:
                return bad(errors=errors)
            said = []
            for z, fields in changes.items():
                said += [f"{z.name_en}: {label} {getattr(z, k) if getattr(z, k) is not None else 'no limit'} → {v if v is not None else 'no limit'}"
                         for k, label, v in (("name_en", "name", fields["name_en"]), ("name_ar", "Arabic name", fields["name_ar"]),
                                             ("capacity", "seats", fields["capacity"])) if getattr(z, k) != v]
                if z.public != fields["public"]:
                    said.append(f"{z.name_en}: {'guests can choose it' if fields['public'] else 'staff only'}")
                for k, v in fields.items():
                    setattr(z, k, v)
                z.save(update_fields=list(fields))
        else:
            return bad(error="Unknown action.")
    if said:
        note(request, [event], "Settings: " + "; ".join(said))
    return JsonResponse(settings_json(event))


# ---------- staff accounts ----------
def _locked(user):
    """Admin accounts can do more than an event manager, so only /admin/ may change them."""
    return user.is_superuser or user.is_staff


def accounts_json(request):
    rows = []
    for u in User.objects.prefetch_related("groups").order_by("-is_active", "username"):
        mine = {g.name for g in u.groups.all()}
        rows.append({"pk": u.pk, "name": u.get_username(), "role": next((r for r in ROLES if r in mine), ""), "active": u.is_active,
                     "me": u.pk == request.user.pk, "locked": _locked(u),
                     "last": timezone.localtime(u.last_login).strftime("%d %b, %H:%M") if u.last_login else ""})
    return {"rows": rows, "roles": list(ROLES)}


def _password(value, user):
    """What is wrong with this password, or nothing."""
    try:
        validate_password(value, user)
    except ValidationError as e:
        return " ".join(e.messages)
    return ""


def _set_role(user, role):
    if Group.objects.filter(name__in=ROLES).count() < len(ROLES):
        call_command("setup_roles")
    user.groups.remove(*Group.objects.filter(name__in=ROLES))
    user.groups.add(Group.objects.get(name=role))


@api(SETTINGS)
def accounts_api(request):
    if request.method != "POST":
        return JsonResponse(accounts_json(request))
    data = body(request)
    action, role, password = data.get("action"), data.get("role"), str(data.get("password") or "")
    if action in ("add", "role") and role not in list(ROLES):
        return bad(error="Choose what this person can use.")
    with transaction.atomic():
        if action == "add":
            user = User(username=User.normalize_username(str(data.get("name") or "").strip()))
            try:
                user.clean_fields(exclude=["password"])
            except ValidationError:
                return bad(error="Enter a username with letters, numbers and @ . + - _ only, without spaces.")
            if User.objects.filter(username__iexact=user.username).exists():
                return bad(error="That username is already taken.")
            problem = _password(password, user)
            if problem:
                return bad(error=problem)
            user.set_password(password)
            user.save()
            _set_role(user, role)
            said = f"Account {user.username} created, {role}"
        else:
            user = get_object_or_404(User.objects.select_for_update(), pk=data.get("pk") if isinstance(data.get("pk"), int) else 0)
            me = user.pk == request.user.pk
            if _locked(user):
                return bad(403, error="This is an admin account. Change it in Admin.")
            if me and action in ("role", "active"):
                return bad(error="You can’t change your own access. Ask another event manager.")
            if action == "role":
                _set_role(user, role)
                said = f"Account {user.username} changed to {role}"
            elif action == "active":
                user.is_active = bool(data.get("active"))
                user.save(update_fields=["is_active"])
                said = f"Account {user.username} turned {'on' if user.is_active else 'off'}"
            elif action == "password":
                problem = _password(password, user)
                if problem:
                    return bad(error=problem)
                user.set_password(password)  # also signs them out everywhere
                user.save(update_fields=["password"])
                if me:
                    update_session_auth_hash(request, user)
                said = f"New password set for {user.username}"
            else:
                return bad(error="Unknown action.")
        note(request, [Event.current()], "Settings: " + said)
    return JsonResponse(accounts_json(request))
