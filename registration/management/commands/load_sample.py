import random
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import Group, User
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from registration.models import BUS_ENTITIES, Entity, Registration, Zone, free_reg_ids

LOCAL_PASSWORD = "lamatna-local"  # local test accounts only


class Command(BaseCommand):
    help = "Fill a local database with made-up attendees."

    def add_arguments(self, parser):
        parser.add_argument("--count", type=int, default=4000)

    def handle(self, count, **options):
        if not settings.DEBUG:
            raise CommandError("Sample people can only be added when DEBUG=1.")
        zones, now, rows, start = list(Zone.objects.all()), timezone.now(), [], Registration.objects.count()
        free = free_reg_ids()
        if count > len(free):
            raise CommandError(f"Only {len(free)} registration numbers are free.")
        for i, number in enumerate(random.sample(free, count), start + 1):
            entity, car = random.choices(Entity.values, [26, 29, 13, 17, 11, 4])[0], random.random() < .88
            at = now - timedelta(days=random.random() ** 2 * 28)
            rows.append(Registration(
                reg_id=number, full_name=f"Sample Attendee {i}", email=f"attendee{i}@example.com", entity=entity, own_car=car,
                needs_bus=random.random() < .7 if not car and entity in BUS_ENTITIES else None,
                zone=random.choices(zones, [24 if z.public else 2 for z in zones])[0], created_at=at,
                email_status="sent", email_sent_at=at, email_opened_at=at + timedelta(hours=2) if random.random() < .9 else None))
        Registration.objects.bulk_create(rows, batch_size=500)
        for name, group in (("portal", "Event managers"), ("desk", "Check-in staff")):
            if not User.objects.filter(username=name).exists():
                User.objects.create_user(name, password=LOCAL_PASSWORD).groups.add(Group.objects.get(name=group))
        self.stdout.write(f"Added {count} sample attendees")
