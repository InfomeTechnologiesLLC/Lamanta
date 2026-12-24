"""Client change of 24 December 2026: the event starts at 9:00, not 8:00. A time staff have edited is kept."""
import datetime

from django.db import migrations


def forward(apps, schema_editor):
    apps.get_model("registration", "Event").objects.filter(start_time=datetime.time(8)).update(start_time=datetime.time(9))


class Migration(migrations.Migration):
    dependencies = [("registration", "0005_manage_event_permission")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
