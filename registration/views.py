import json
from functools import wraps

from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.auth.decorators import login_required, permission_required
from django.contrib.auth.views import LoginView
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.db import connection, transaction
from django.db.models import Count
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from . import reports, signup
from .mailer import qr_png, reminder_draft, send_soon, when
from .models import BUS_ENTITIES, ENTITY_AR, Entity, Event, Registration, Zone

PIXEL = bytes.fromhex("47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b")
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PORTAL, CHECK_IN, SETTINGS = "registration.use_portal", "registration.check_in", "registration.manage_event"


def body(request):
    try:
        data = json.loads(request.body)
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def zone_json(z):
    return {"id": z.code, "en": z.name_en, "ar": z.name_ar, "hex": z.color, "dark": z.dark_text, "priv": not z.public, "band": z.wristband}


def zone_list():
    return [zone_json(z) for z in Zone.objects.all()]


def api(permission):
    """JSON endpoints answer 401/403 instead of redirecting to the sign-in page."""
    def wrap(view):
        @never_cache
        @wraps(view)
        def inner(request, *args, **kwargs):
            if not request.user.is_authenticated:
                return JsonResponse({"error": "signed_out"}, status=401)
            if not request.user.has_perm(permission):
                return JsonResponse({"error": "not_allowed"}, status=403)
            response = view(request, *args, **kwargs)
            send_soon(force=request.method == "POST")
            return response
        return inner
    return wrap


# ---------- public ----------
def seats_left():
    """Seats left in each zone guests can choose; None means no limit."""
    zones = Zone.objects.filter(public=True).annotate(taken=Count("registration"))
    return {z.code: None if z.capacity is None else max(0, z.capacity - z.taken) for z in zones}


@never_cache
@require_GET
def seats_api(request):
    return JsonResponse(seats_left())


@never_cache
@ensure_csrf_cookie
@require_GET
def register_page(request):
    send_soon(force=False)
    event = Event.current()
    left = seats_left()
    zones = [zone_json(z) | {"left": left[z.code]} for z in Zone.objects.filter(public=True)]
    cfg = {"zones": zones, "entities": [[e, ENTITY_AR[e]] for e in Entity.values], "bus": sorted(BUS_ENTITIES),
           "when": when(event) if event else {}, "venue": [event.venue_en, event.venue_ar] if event else ["", ""],
           "domain": min(event.domains(), default="") if event else ""}
    return render(request, "registration/register.html", {"cfg": cfg, "open": bool(event and event.registration_open)})


@require_POST
def register_api(request):
    data = body(request)
    if data.get("website"):  # hidden field that only bots fill in
        return JsonResponse({"ok": True})
    reg, errors = signup.register(data)
    if errors:
        return JsonResponse({"errors": errors}, status=422)
    send_soon()
    return JsonResponse({"ok": True, "email": reg.email, "zone": reg.zone.code})


@require_POST
def check_api(request):
    errors = signup.check_guest(body(request))
    if errors.get("email") == "e_dup":  # their email may have been put back in the queue
        send_soon()
    return JsonResponse({"errors": errors} if errors else {"ok": True}, status=422 if errors else 200)


@never_cache
def opened(request, token):
    Registration.objects.filter(token=token, email_opened_at__isnull=True).update(email_opened_at=timezone.now())
    return HttpResponse(PIXEL, content_type="image/gif")


@never_cache
def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return HttpResponse("ok", content_type="text/plain")


# ---------- sign in ----------
class SignIn(LoginView):
    template_name = "registration/login.html"
    redirect_authenticated_user = True
    LIMIT, WAIT = 8, 10 * 60

    def key(self):
        # The proxy sets X-Real-IP; see deploy/nginx.conf
        ip = self.request.META.get("HTTP_X_REAL_IP") or self.request.META["REMOTE_ADDR"]
        return "signin:%s:%s" % (ip[:45], self.request.POST.get("username", "").lower().encode().hex()[:120])

    def post(self, request, *args, **kwargs):
        if cache.get(self.key(), 0) >= self.LIMIT:
            return self.render_to_response(self.get_context_data(form=self.get_form_class()(request), locked=True), status=429)
        return super().post(request, *args, **kwargs)

    def form_invalid(self, form):
        cache.set(self.key(), cache.get(self.key(), 0) + 1, self.WAIT)
        return super().form_invalid(form)

    def form_valid(self, form):
        cache.delete(self.key())
        return super().form_valid(form)


@login_required
def go(request):
    if request.user.has_perm(PORTAL):
        return redirect("portal")
    if request.user.has_perm(CHECK_IN):
        return redirect("scan")
    return render(request, "registration/no_access.html", status=403)


# ---------- portal ----------
@never_cache
@ensure_csrf_cookie
@login_required
@permission_required(PORTAL, raise_exception=True)
def portal(request):
    return render(request, "registration/portal.html", {"cfg": {
        "zones": zone_list(), "entities": Entity.values, "bus": sorted(BUS_ENTITIES), "draft": reminder_draft(Event.current()),
        "canDelete": request.user.has_perm(SETTINGS)}})


@api(PORTAL)
def overview_api(request):
    return JsonResponse(reports.overview())


@api(PORTAL)
def live_api(request):
    return JsonResponse(reports.live())


def page_size(request, usual, most):
    try:
        return min(max(int(request.GET.get("limit", usual)), 1), most)
    except ValueError:
        return usual


@api(PORTAL)
def arrivals_api(request):
    found = reports.arrivals(request.GET)
    return JsonResponse({
        "total": Registration.objects.filter(checked_in_at__isnull=False).count(), "found": found.count(), "guests": Registration.objects.count(),
        "rows": [{"pk": r.pk, "id": r.reg_id, "name": r.full_name, "email": r.email, "entity": r.entity, "zone": r.zone.code,
                  "time": timezone.localtime(r.checked_in_at).strftime("%H:%M"), "day": timezone.localtime(r.checked_in_at).strftime("%d %b %Y").lstrip("0"),
                  "desk": r.checked_in_desk, "by": r.checked_in_by.get_username() if r.checked_in_by else ""}
                 for r in found[:page_size(request, 50, 5000)]]})


@api(PORTAL)
def people_api(request):
    rows = reports.people()
    found, counts = reports.filtered(request.GET, rows)
    limit = page_size(request, 25, 500)
    return JsonResponse({"total": len(rows), "found": len(found), "counts": counts, "rows": [
        {k: p[k] for k in ("pk", "id", "name", "email", "entity", "travel", "zone", "mail", "arrival")}
        | {"day": p["day"].strftime("%d %b %Y").lstrip("0")} for p in found[:limit]]})


def person_json(r):
    def clock(t):
        return timezone.localtime(t).strftime("%d %b, %H:%M") if t else ""

    return {"pk": r.pk, "id": r.reg_id, "name": r.full_name, "email": r.email, "entity": r.entity, "travel": r.travel, "zone": r.zone.code,
            "mail": "open" if r.email_opened_at else r.email_status, "sent": clock(r.email_sent_at), "opened": clock(r.email_opened_at),
            "error": r.email_error, "car": r.own_car, "bus": r.needs_bus, "arrived": clock(r.checked_in_at), "desk": r.checked_in_desk,
            "history": [{"what": e.change_message, "who": e.user.get_username(), "at": clock(e.action_time)}
                        for e in LogEntry.objects.filter(content_type=ContentType.objects.get_for_model(r), object_id=str(r.pk))
                        .exclude(change_message="").exclude(change_message__startswith="[").select_related("user")[:12]]}


def note(request, objects, text):
    """Record who did what. Shown in each person's panel and in Settings."""
    # Not log_actions(): the live server's older Django doesn't have it
    LogEntry.objects.bulk_create([
        LogEntry(user_id=request.user.pk, content_type=ContentType.objects.get_for_model(o), object_id=str(o.pk),
                 object_repr=str(o)[:200], action_flag=CHANGE, change_message=text) for o in objects])


def delete_person(request, reg):
    """For good, so only event managers may. Settings keeps a line about who deleted whom."""
    if not request.user.has_perm(SETTINGS):
        return JsonResponse({"error": "not_allowed"}, status=403)
    with transaction.atomic():
        note(request, [Event.current()], f"Settings: Guest deleted: {reg.full_name} ({reg.reg_id}, {reg.zone})")
        # Their history goes too: MySQL may give the same id to someone else later
        LogEntry.objects.filter(content_type=ContentType.objects.get_for_model(reg), object_id=str(reg.pk)).delete()
        reg.delete()
    return JsonResponse({"deleted": True})


@api(PORTAL)
def person_api(request, pk):
    reg = get_object_or_404(Registration.objects.select_related("zone"), pk=pk)
    if request.method == "POST":
        data = body(request)
        action = data.get("action")
        if action == "delete":
            return delete_person(request, reg)
        if action == "zone":
            zone = get_object_or_404(Zone, code=data.get("zone"))
            note(request, [reg], f"Zone changed from {reg.zone} to {zone}")
            reg.zone = zone
            reg.save(update_fields=["zone"])
        elif action == "edit":
            saved, errors, changes = signup.staff_save(data, reg)
            if errors:
                return JsonResponse({"errors": errors}, status=422)
            if changes:
                note(request, [saved], "; ".join(changes))
        elif action == "resend":
            reg.queue_email()
            note(request, [reg], "Confirmation email sent again")
        elif action == "undo_checkin":
            note(request, [reg], f"Check-in undone ({reg.checked_in_desk or 'no desk'})")
            reg.checked_in_at, reg.checked_in_by, reg.checked_in_desk, reg.checkin_ref = None, None, "", ""
            reg.save(update_fields=["checked_in_at", "checked_in_by", "checked_in_desk", "checkin_ref"])
        else:
            return JsonResponse({"error": "unknown_action"}, status=400)
    return JsonResponse(person_json(reg))


@api(PORTAL)
def qr_image(request, pk):
    return HttpResponse(qr_png(get_object_or_404(Registration.objects.select_related("zone"), pk=pk)), content_type="image/png")


def download(data, name):
    response = HttpResponse(data, content_type=XLSX)
    response["Content-Disposition"] = f'attachment; filename="lamatna-{name}-{timezone.localdate():%Y-%m-%d}.xlsx"'
    return response


@api(PORTAL)
def attendees_file(request):
    return download(reports.attendees_xlsx(reports.filtered(request.GET)[0]), "attendees")


@api(PORTAL)
def arrivals_file(request):
    return download(reports.arrivals_xlsx(reports.arrivals(request.GET)), "checked-in")


@api(PORTAL)
def opens_file(request):
    return download(reports.opens_xlsx(), "email-opens")


# ---------- check-in ----------
@never_cache
@ensure_csrf_cookie
@login_required
@permission_required(CHECK_IN, raise_exception=True)
def scan(request):
    return render(request, "registration/scan.html", {"cfg": {"zones": zone_list()}})


@api(CHECK_IN)
def scan_api(request):
    arrived = Registration.objects.filter(checked_in_at__isnull=False)
    if request.method != "POST":
        return JsonResponse({"count": arrived.count()})
    data = body(request)
    code, ref = str(data.get("code", "")).strip().upper()[:40], str(data.get("ref", ""))[:40]
    number, _, secret = code.partition("-")
    reg = Registration.objects.select_related("zone").filter(reg_id=number).first()
    # A number alone counts only when staff type it: a scanned code must hold the secret part too
    if reg and code != reg.qr_text and (secret or not data.get("typed")):
        reg = None
    if not reg:
        return JsonResponse({"status": "unknown", "code": code[:24], "count": arrived.count()})
    # One conditional update, so two desks scanning the same code can't both succeed
    first = Registration.objects.filter(pk=reg.pk, checked_in_at__isnull=True).update(
        checked_in_at=timezone.now(), checked_in_by=request.user, checked_in_desk=str(data.get("desk", ""))[:40], checkin_ref=ref)
    reg.refresh_from_db()
    # Same ref means this device is repeating a scan whose answer got lost on the network
    ok = bool(first) or (ref != "" and reg.checkin_ref == ref)
    return JsonResponse({"status": "ok" if ok else "used", "name": reg.full_name, "entity": reg.entity, "id": reg.reg_id, "zone": reg.zone.code,
                         "time": timezone.localtime(reg.checked_in_at).strftime("%H:%M") if reg.checked_in_at else "", "desk": reg.checked_in_desk,
                         "count": arrived.count()})
