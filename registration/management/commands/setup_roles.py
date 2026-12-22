from django.contrib.auth.models import Group, Permission
from django.core.management.base import BaseCommand

ROLES = {"Event managers": ["use_portal", "check_in", "manage_event"], "Portal staff": ["use_portal", "check_in"], "Check-in staff": ["check_in"]}


class Command(BaseCommand):
    help = "Create the staff groups. Safe to run again."

    def handle(self, **options):
        for name, codes in ROLES.items():
            group, _ = Group.objects.get_or_create(name=name)
            group.permissions.add(*Permission.objects.filter(codename__in=codes, content_type__app_label="registration"))
