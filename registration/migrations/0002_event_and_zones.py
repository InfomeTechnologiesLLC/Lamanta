import datetime

from django.db import migrations

ZONES = [
    # code, English, Arabic, wristband, colour, dark text, public
    ("blue", "Blue Line", "الخط الأزرق", "blue", "#1F4FC4", False, True),
    ("green", "Green Line", "الخط الأخضر", "green", "#0B7F2B", False, True),
    ("purple", "Purple Line", "الخط البنفسجي", "purple", "#8A35D0", False, True),
    ("red", "Red Line", "الخط الأحمر", "red", "#D5161C", False, True),
    ("vip", "VIP / VVIP", "كبار الشخصيات", "gold", "#D9A21B", True, False),
]


def add(apps, schema_editor):
    Zone, Event = apps.get_model("registration", "Zone"), apps.get_model("registration", "Event")
    for i, (code, en, ar, band, color, dark, public) in enumerate(ZONES):
        Zone.objects.create(code=code, name_en=en, name_ar=ar, wristband=band, color=color, dark_text=dark, public=public, position=i)
    Event.objects.create(date=datetime.date(2027, 1, 27), start_time=datetime.time(8), venue_en="Etihad Arena", venue_ar="الاتحاد أرينا")


class Migration(migrations.Migration):
    dependencies = [("registration", "0001_initial")]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
