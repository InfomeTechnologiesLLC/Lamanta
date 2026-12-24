"""Registration rules. Errors are codes; the page holds the English and Arabic wording."""
import re
import uuid
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import BUS_ENTITIES, Entity, Event, Registration, Zone

RESEND_AFTER = timedelta(minutes=10)


def _yes_no(value):
    return {"yes": True, "no": False}.get(value)


def clean(data, event, staff=False):
    def get(key):
        return data[key].strip() if isinstance(data.get(key), str) else ""

    out, errors = {}, {}
    out["full_name"] = re.sub(r"\s+", " ", get("name"))
    # Links in a name would let strangers use our emails to send spam
    if not 3 <= len(out["full_name"]) <= 120 or re.search(r"[<>{}@]|://|www\.", out["full_name"], re.I):
        errors["name"] = "e_name"

    out["email"] = get("email").lower()
    try:
        validate_email(out["email"])
        if len(out["email"]) > 200:
            raise ValidationError("too long")
        if not staff and event.domains() and out["email"].rsplit("@", 1)[1] not in event.domains():
            errors["email"] = "e_domain"
    except ValidationError:
        errors["email"] = "e_email"

    out["entity"] = get("entity")
    if out["entity"] not in Entity.values:
        errors["entity"] = "e_pick"

    out["own_car"] = _yes_no(get("car"))
    if out["own_car"] is None:
        errors["car"] = "e_pick"

    out["needs_bus"] = None
    if out["own_car"] is False and out["entity"] in BUS_ENTITIES:
        out["needs_bus"] = _yes_no(get("bus"))
        if out["needs_bus"] is None:
            errors["bus"] = "e_pick"
    return out, errors


def check_guest(data):
    """Errors for the first step alone, so nobody fills in the rest with an email that is already registered."""
    event = Event.current()
    if not event or not event.registration_open:
        return {"form": "e_closed"}
    fields, errors = clean(data, event)
    errors = {k: v for k, v in errors.items() if k in ("name", "email")}
    if not errors:
        existing = Registration.objects.filter(email=fields["email"]).first()
        if existing:
            return _duplicate(existing)
    return errors


def register(data):
    """Returns (registration, errors)."""
    event = Event.current()
    if not event or not event.registration_open:
        return None, {"form": "e_closed"}
    fields, errors = clean(data, event)
    if errors:
        return None, errors

    existing = Registration.objects.filter(email=fields["email"]).first()
    if existing:
        return None, _duplicate(existing)

    def take_seat():
        # The lock makes simultaneous sign-ups for the last seats queue up
        zone = Zone.objects.select_for_update().filter(code=str(data.get("zone", "")), public=True).first()
        if not zone:
            return None, {"zone": "e_pick"}
        if zone.capacity is not None and Registration.objects.filter(zone=zone).count() >= zone.capacity:
            return None, {"zone": "e_full"}
        return Registration.objects.create(zone=zone, **fields), {}

    return _create(take_seat, fields["email"])


def _create(create, email):
    """Tries again if someone else took the same new number at the same moment."""
    for _ in range(5):
        try:
            with transaction.atomic():
                return create()
        except IntegrityError:
            if Registration.objects.filter(email=email).exists():  # same email submitted twice at once
                return None, {"email": "e_dup"}
    raise RuntimeError("Could not find a free registration number")


def staff_save(data, reg=None):
    """Add or correct someone from the portal. Returns (registration, errors, what changed)."""
    fields, errors = clean(data, Event.current(), staff=True)
    fields["zone"] = Zone.objects.filter(code=str(data.get("zone", ""))).first()
    if not fields["zone"]:
        errors["zone"] = "e_pick"
    if "email" not in errors and Registration.objects.filter(email=fields["email"]).exclude(pk=reg and reg.pk).exists():
        errors["email"] = "e_dup"
    if errors:
        return None, errors, []
    if reg is None:
        status = Registration.EmailStatus.PENDING if data.get("send") else Registration.EmailStatus.NONE
        reg, errors = _create(lambda: (Registration.objects.create(email_status=status, **fields), {}), fields["email"])
        return reg, errors, ["Added in the portal"]
    try:
        with transaction.atomic():
            before = _summary(reg)
            if reg.email != fields["email"]:  # nothing sent to the old address counts any more
                fields |= {"token": uuid.uuid4(), "email_sent_at": None, "email_opened_at": None, **Registration.queued()}
            for name, value in fields.items():
                setattr(reg, name, value)
            reg.save(update_fields=list(fields))
            return reg, {}, [f"{k}: {before[k]} → {v}" for k, v in _summary(reg).items() if v != before[k]]
    except IntegrityError:
        return None, {"email": "e_dup"}, []


def _summary(reg):
    travel = {"car": "own car", "bus": "bus", "none": "neither"}
    return {"Name": reg.full_name, "Email": reg.email, "Entity": reg.entity, "Travel": travel[reg.travel], "Zone": str(reg.zone)}


def _duplicate(reg):
    """Someone registering again has usually lost the email, so send it again, but not endlessly."""
    if reg.email_status == Registration.EmailStatus.SENT and reg.email_sent_at < timezone.now() - RESEND_AFTER:
        reg.queue_email()
    return {"email": "e_dup"}
