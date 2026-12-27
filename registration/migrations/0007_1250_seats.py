"""Client change of 25 December 2026: 1,250 seats in each zone instead of 1,000. A limit staff have edited is kept."""
from django.db import migrations


def forward(apps, schema_editor):
    apps.get_model("registration", "Zone").objects.filter(public=True, capacity=1000).update(capacity=1250)


class Migration(migrations.Migration):
    dependencies = [("registration", "0006_nine_oclock_start")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
