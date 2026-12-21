"""Client changes of December 2026: 28 January, zones instead of lines, 1,000 seats in each.

Only values nobody has edited are changed."""
import datetime

from django.db import migrations

ZONES = [  # code, old and new English, Arabic and colour
    ("blue", "Blue Line", "Blue Zone", "الخط الأزرق", "المنطقة الزرقاء", "#1F4FC4", "#1E4A9E"),
    ("green", "Green Line", "Green Zone", "الخط الأخضر", "المنطقة الخضراء", "#0B7F2B", "#2B821B"),
    ("purple", "Purple Line", "Purple Zone", "الخط البنفسجي", "المنطقة البنفسجية", "#8A35D0", "#A81F9F"),
    ("red", "Red Line", "Red Zone", "الخط الأحمر", "المنطقة الحمراء", "#D5161C", "#D5161C"),
]


def forward(apps, schema_editor):
    Event, Zone = apps.get_model("registration", "Event"), apps.get_model("registration", "Zone")
    Event.objects.filter(date=datetime.date(2027, 1, 27)).update(date=datetime.date(2027, 1, 28))
    for code, old_en, en, old_ar, ar, old_color, color in ZONES:
        zone = Zone.objects.filter(code=code)
        zone.filter(name_en=old_en).update(name_en=en)
        zone.filter(name_ar=old_ar).update(name_ar=ar)
        zone.filter(color=old_color).update(color=color)
        zone.filter(capacity=None).update(capacity=1000)


class Migration(migrations.Migration):
    dependencies = [("registration", "0003_portal_tools")]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
