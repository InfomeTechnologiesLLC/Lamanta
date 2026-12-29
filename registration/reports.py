"""Attendee filters, dashboard figures and Excel files.

An event has a few thousand people, so rows are loaded once and filtered in Python.
That keeps the per-option counts exact and avoids needing MySQL's time zone tables.
"""
import io
from collections import Counter
from datetime import date, datetime, timezone as tz

from django.db.models import Q
from django.utils import timezone
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from .mailer import MONTHS_AR, MONTHS_EN, SUBJECT
from .models import BUS_ENTITIES, Entity, Registration, Zone

FIELDS = ("pk", "reg_id", "full_name", "email", "entity", "own_car", "needs_bus", "zone__code", "created_at",
          "email_status", "email_sent_at", "email_opened_at", "checked_in_at")
GROUPS = ("entity", "zone", "travel", "mail", "arrival")
SORTS = {"name": lambda p: p["name"].casefold(), "email": lambda p: p["email"], "entity": lambda p: p["entity"],
         "travel": lambda p: p["travel"], "zone": lambda p: p["zone"], "at": lambda p: p["at"], "mail": lambda p: p["mail"]}


def people():
    return [{
        "pk": r["pk"], "id": r["reg_id"], "name": r["full_name"], "email": r["email"], "entity": r["entity"],
        "own_car": r["own_car"], "needs_bus": r["needs_bus"], "zone": r["zone__code"],
        "travel": "car" if r["own_car"] else "bus" if r["needs_bus"] else "none",
        "at": r["created_at"], "day": timezone.localdate(r["created_at"]),
        "sent_at": r["email_sent_at"], "opened_at": r["email_opened_at"],
        "mail": "open" if r["email_opened_at"] else r["email_status"], "arrival": "in" if r["checked_in_at"] else "out",
    } for r in Registration.objects.order_by("-created_at").values(*FIELDS)]


def _day(value):
    try:
        return date.fromisoformat(value or "")
    except ValueError:
        return None


def filtered(params, rows=None):
    """Options in one group widen the results; separate groups narrow them. Returns (rows, counts per option)."""
    rows = people() if rows is None else rows
    chosen = {g: set(params.getlist(g)) for g in GROUPS}
    words = params.get("q", "").lower().split()
    start, end = _day(params.get("from")), _day(params.get("to"))
    counts, result = {g: Counter() for g in GROUPS}, []
    for p in rows:
        text = f"{p['name']} {p['email']} {p['id']}".lower()
        if not all(w in text for w in words) or (start and p["day"] < start) or (end and p["day"] > end):
            continue
        misses = [g for g in GROUPS if chosen[g] and p[g] not in chosen[g]]
        if not misses:
            result.append(p)
        for g in GROUPS:  # a group's counts ignore its own selection, so they show what adding an option gives
            if not misses or misses == [g]:
                counts[g][p[g]] += 1
    result.sort(key=SORTS.get(params.get("sort"), SORTS["at"]), reverse=params.get("dir") == "desc")
    return result, counts


def overview():
    rows = people()
    by_zone = Counter(p["zone"] for p in rows)
    entities = []
    for e in Entity.values:
        travel = Counter(p["travel"] for p in rows if p["entity"] == e)
        entities.append({"name": e, "total": sum(travel.values()), **{k: travel[k] for k in ("car", "bus", "none")}})
    days, series = Counter(p["day"] for p in rows), []
    if days:
        span = range(min(days).toordinal(), max(days).toordinal() + 1)
        series = [[d.isoformat(), days[d]] for d in map(date.fromordinal, span)][-60:]
    return {
        "as_of": timezone.localtime().strftime("%d %B %Y, %H:%M"), "total": len(rows),
        "sent": sum(1 for p in rows if p["sent_at"]), "opened": sum(1 for p in rows if p["opened_at"]),
        "failed": sum(1 for p in rows if p["mail"] == "failed"),
        "travel": {k: sum(e[k] for e in entities) for k in ("car", "bus", "none")},
        "entities": sorted(entities, key=lambda e: -e["total"]),
        "zones": {z.code: {"taken": by_zone[z.code], "capacity": z.capacity} for z in Zone.objects.all()}, "days": series,
    }


def daily():
    """Figures for the printed and emailed summary, laid out like the client's own report."""
    d, today = overview(), timezone.localdate()
    ring, start = [], 0
    for key, label in (("car", "Own car"), ("bus", "Bus"), ("none", "Neither")):
        size = d["travel"][key] * 100 / d["total"] if d["total"] else 0
        ring.append({"key": key, "label": label, "n": d["travel"][key], "share": f"{size:.1f}", "size": f"{size:.3f}", "offset": f"{-start:.3f}"})
        start += size
    seats = [{"name": z.name_en, "color": z.color, "capacity": z.capacity, "taken": d["zones"][z.code]["taken"],
              "left": None if z.capacity is None else max(0, z.capacity - d["zones"][z.code]["taken"])} for z in Zone.objects.all()]
    return {**d, "ring": ring, "seats": seats, "open_rate": f"{d['opened'] * 100 / d['sent'] if d['sent'] else 0:.1f}",
            "day_en": f"{today.day} {MONTHS_EN[today.month - 1]} {today.year}", "day_ar": f"{today.day} {MONTHS_AR[today.month - 1]} {today.year}",
            "clock": timezone.localtime().strftime("%H:%M")}


def live():
    everyone = Registration.objects.order_by()
    total = Counter(everyone.values_list("zone__code", flat=True))
    arrived = Counter(everyone.filter(checked_in_at__isnull=False).values_list("zone__code", flat=True))
    latest = everyone.filter(checked_in_at__isnull=False).select_related("zone").order_by("-checked_in_at")[:7]
    return {"total": sum(total.values()), "arrived": sum(arrived.values()),
            "zones": {code: {"total": n, "arrived": arrived[code]} for code, n in total.items()},
            "latest": [{"id": r.reg_id, "name": r.full_name, "entity": r.entity, "zone": r.zone.code, "desk": r.checked_in_desk,
                        "time": timezone.localtime(r.checked_in_at).strftime("%H:%M")} for r in latest]}


def arrivals(params):
    """Only guests who were scanned in, newest first. Search covers name, email, registration number and desk."""
    found = Registration.objects.filter(checked_in_at__isnull=False).select_related("zone", "checked_in_by").order_by("-checked_in_at", "-pk")
    words = params.get("q", "").split()
    if words:
        guest = Q()
        for word in words:
            guest &= Q(full_name__icontains=word) | Q(email__icontains=word) | Q(reg_id__icontains=word)
        found = found.filter(guest | Q(checked_in_desk__icontains=" ".join(words)))  # as a phrase, or "desk 2" finds every number with a 2
    if params.get("zone"):
        found = found.filter(zone__code=params["zone"])
    return found


def _workbook(title, headings, widths, rows):
    book = Workbook(write_only=True)
    sheet = book.create_sheet(title)
    for i, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(i)].width = width
    sheet.freeze_panes = "A2"

    def cell(value, heading=False):
        c = WriteOnlyCell(sheet, value=value)
        if isinstance(value, str):
            c.data_type = "s"  # text typed by guests must never run as a formula
        if isinstance(value, datetime):
            c.number_format = "dd/mm/yyyy hh:mm"
        if heading:
            c.font, c.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="22504F")
        return c

    sheet.append([cell(h, heading=True) for h in headings])
    for row in rows:
        sheet.append([cell(v) for v in row])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def _yes(value):
    return "Yes" if value else "No"


def attendees_xlsx(rows):
    names = {code: name.removesuffix(" Zone") for code, name in Zone.objects.values_list("code", "name_en")}  # "Purple", as in the client's sheet
    return _workbook(
        "Attendees", ["Full name", "Work email address", "Entity / Affiliate", "Own car?", "Bus service?", "Seating zone", "Registration ID"],
        [34, 38, 20, 12, 14, 18, 18],
        ([p["name"], p["email"], p["entity"], _yes(p["own_car"]),
          _yes(p["needs_bus"]) if not p["own_car"] and p["entity"] in BUS_ENTITIES else "", names[p["zone"]], p["id"]] for p in rows))


def arrivals_xlsx(rows):
    return _workbook(
        "Checked in", ["Full name", "Work email address", "Entity / Affiliate", "Seating zone", "Registration ID", "Checked in at", "Desk", "Checked in by"],
        [34, 38, 20, 18, 18, 20, 18, 18],
        ([r.full_name, r.email, r.entity, r.zone.name_en.removesuffix(" Zone"), r.reg_id, timezone.localtime(r.checked_in_at).replace(tzinfo=None),
          r.checked_in_desk, r.checked_in_by.get_username() if r.checked_in_by else ""] for r in rows))


def opens_xlsx():
    opened = sorted((p for p in people() if p["opened_at"]), key=lambda p: p["opened_at"])
    return _workbook("Email opens", ["Subject", "Email", "Status", "Open At (UTC)"], [36, 38, 12, 20],
                     ([SUBJECT, p["email"], "open", p["opened_at"].astimezone(tz.utc).replace(tzinfo=None)] for p in opened))
