import secrets
import uuid
from datetime import time

from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.utils import timezone


def free_reg_ids():
    """Unused 4-digit numbers; longer ones only if all 9,000 are taken."""
    used = set(Registration.objects.values_list("reg_id", flat=True))
    for size in (4, 5, 6):
        free = [n for n in map(str, range(10 ** (size - 1), 10 ** size)) if n not in used]
        if free:
            return free


def new_reg_id():
    return secrets.choice(free_reg_ids())


class Entity(models.TextChoices):
    DMT = "DMT", "DMT"
    ADM = "ADM", "ADM"
    DRM = "DRM", "DRM"
    AAM = "AAM", "AAM"
    AD_MOBILITY = "AD Mobility", "AD Mobility"
    ADREC = "ADREC", "ADREC"


ENTITY_AR = {
    "DMT": "دائرة البلديات والنقل", "ADM": "بلدية مدينة أبوظبي", "DRM": "بلدية منطقة الظفرة",
    "AAM": "بلدية منطقة العين", "AD Mobility": "أبوظبي للتنقل", "ADREC": "مركز أبوظبي العقاري",
}
BUS_ENTITIES = {"AAM", "DRM"}


class Event(models.Model):
    """The single event this site runs."""
    date = models.DateField()
    start_time = models.TimeField()
    venue_en = models.CharField("venue (English)", max_length=120)
    venue_ar = models.CharField("venue (Arabic)", max_length=120)
    registration_open = models.BooleanField(default=False)
    report_emails = models.TextField(blank=True, editable=False)
    report_time = models.TimeField(default=time(8), editable=False)
    report_daily = models.BooleanField(default=False, editable=False)
    report_last = models.DateField(null=True, editable=False)  # the latest day that needs no more reports
    allowed_domains = models.TextField(
        "allowed email domains", blank=True,
        help_text="One per line, for example dmt.gov.ae. Leave empty to accept any address.")

    class Meta:
        verbose_name_plural = "event"

    def __str__(self):
        return f"Lamatna, {self.date:%d %B %Y}"

    @classmethod
    def current(cls):
        return cls.objects.order_by("pk").first()

    def domains(self):
        return {d.strip().lower().lstrip("@") for d in self.allowed_domains.splitlines() if d.strip()}


class Zone(models.Model):
    code = models.SlugField(max_length=20, unique=True)
    name_en = models.CharField("name (English)", max_length=60)
    name_ar = models.CharField("name (Arabic)", max_length=60)
    wristband = models.CharField("wristband colour name", max_length=30)
    color = models.CharField(max_length=7, validators=[RegexValidator(r"^#[0-9A-Fa-f]{6}$", "Use a colour like #1F4FC4")])
    dark_text = models.BooleanField(default=False, help_text="Black text on this colour, for light colours")
    capacity = models.PositiveIntegerField(null=True, blank=True, help_text="Leave empty for no limit")
    public = models.BooleanField(default=True, help_text="Guests can choose this zone themselves")
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position"]

    def __str__(self):
        return self.name_en


class Queued(models.Model):
    """An email waiting for the worker, with its retries."""
    class EmailStatus(models.TextChoices):
        PENDING = "pending", "Waiting to send"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        NONE = "none", "Not sent"

    email_status = models.CharField(max_length=10, choices=EmailStatus.choices, default=EmailStatus.PENDING, editable=False)
    email_next_at = models.DateTimeField(default=timezone.now, editable=False)
    email_attempts = models.PositiveSmallIntegerField(default=0, editable=False)
    email_error = models.CharField(max_length=300, blank=True, editable=False)
    email_sent_at = models.DateTimeField(null=True, blank=True, editable=False)

    class Meta:
        abstract = True

    @classmethod
    def queued(cls):
        """Field values that put an email (back) in the queue."""
        return {"email_status": cls.EmailStatus.PENDING, "email_next_at": timezone.now(), "email_attempts": 0, "email_error": ""}

    def queue_email(self):
        fields = self.queued()
        for name, value in fields.items():
            setattr(self, name, value)
        self.save(update_fields=list(fields))


class Registration(Queued):
    reg_id = models.CharField("registration number", max_length=12, unique=True, default=new_reg_id, editable=False)
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    full_name = models.CharField(max_length=120)
    email = models.EmailField("work email", max_length=200, unique=True)
    entity = models.CharField(max_length=20, choices=Entity.choices)
    own_car = models.BooleanField()
    needs_bus = models.BooleanField(null=True, blank=True, help_text="Only asked of AAM and DRM staff without a car")
    zone = models.ForeignKey(Zone, on_delete=models.PROTECT)
    created_at = models.DateTimeField(default=timezone.now, editable=False, db_index=True)

    email_opened_at = models.DateTimeField(null=True, blank=True, editable=False)

    checked_in_at = models.DateTimeField(null=True, blank=True, editable=False, db_index=True)
    checked_in_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, editable=False, on_delete=models.SET_NULL)
    checked_in_desk = models.CharField(max_length=40, blank=True, editable=False)
    checkin_ref = models.CharField(max_length=40, blank=True, editable=False)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["email_status", "email_next_at"], name="email_queue")]
        permissions = [("use_portal", "Can use the staff portal"), ("check_in", "Can check guests in"),
                       ("manage_event", "Can change event settings in the portal")]

    def __str__(self):
        return f"{self.full_name} ({self.reg_id})"

    @property
    def qr_text(self):
        """What the QR code holds. The part after the number can't be guessed, so nobody can make a code for someone else."""
        return f"{self.reg_id}-{self.token.hex[:8].upper()}" if self.reg_id.isdigit() else self.reg_id

    def save(self, *args, **kwargs):
        self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    @property
    def travel(self):
        return "car" if self.own_car else "bus" if self.needs_bus else "none"


class Reminder(models.Model):
    """One message sent by staff to many guests."""
    ref = models.UUIDField(unique=True)  # from the browser, so a repeated click can't send twice
    subject = models.CharField(max_length=150)
    text_en = models.TextField()
    text_ar = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(default=timezone.now)
    stopped = models.PositiveIntegerField(default=0)  # how many were left unsent when staff stopped it

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.subject


class Delivery(Queued):
    reminder = models.ForeignKey(Reminder, on_delete=models.CASCADE, related_name="deliveries")
    registration = models.ForeignKey(Registration, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["reminder", "registration"], name="one_per_guest")]
        indexes = [models.Index(fields=["email_status", "email_next_at"], name="reminder_queue")]
