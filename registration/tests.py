import io
import json
import smtplib
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest import mock

from django.contrib.auth.hashers import make_password
from django.contrib.auth.models import Group, User
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from openpyxl import load_workbook

from . import mailer
from .models import Event, Registration, Zone

GUEST = {"name": "Sara Test", "email": "Sara@Example.com", "entity": "DMT", "car": "yes", "zone": "purple"}
PASSWORD = make_password("x")  # hashing is slow on purpose, so do it once


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("setup_roles")
        Event.objects.update(registration_open=True)
        cls.staff = User.objects.create(username="portal", password=PASSWORD)
        cls.staff.groups.add(Group.objects.get(name="Portal staff"))
        cls.desk = User.objects.create(username="desk", password=PASSWORD)
        cls.desk.groups.add(Group.objects.get(name="Check-in staff"))

    def post(self, url, data):
        return self.client.post(url, json.dumps(data), content_type="application/json")

    def register(self, **changes):
        return self.post(reverse("register_api"), {**GUEST, **changes})

    def errors(self, **changes):
        r = self.register(**changes)
        self.assertEqual(r.status_code, 422)
        return r.json()["errors"]

    def person(self, **changes):
        fields = {"full_name": "Sara Test", "email": "sara@example.com", "entity": "DMT", "own_car": True, "zone": Zone.objects.get(code="purple")}
        return Registration.objects.create(**{**fields, **changes})


class SignupTests(Base):
    def test_registers_and_queues_email(self):
        self.assertEqual(self.register().status_code, 200)
        reg = Registration.objects.get()
        self.assertEqual((reg.email, reg.zone.code, reg.email_status, reg.needs_bus), ("sara@example.com", "purple", "pending", None))
        self.assertRegex(reg.reg_id, r"^[1-9]\d{3}$")

    def test_same_new_number_at_the_same_moment(self):
        self.person(reg_id="1234", email="first@example.com")
        with mock.patch("registration.models.secrets.choice", side_effect=["1234", "5678"]):
            self.assertEqual(self.register().status_code, 200)
        self.assertEqual(Registration.objects.get(email="sara@example.com").reg_id, "5678")

    def test_bus_question_only_for_aam_and_drm_without_a_car(self):
        for entity in ("AAM", "DRM"):
            self.assertEqual(self.errors(entity=entity, car="no"), {"bus": "e_pick"})
        self.register(entity="DRM", car="no", bus="yes")
        self.assertTrue(Registration.objects.get().needs_bus)
        self.register(email="b@example.com", entity="ADM", car="no", bus="yes")
        self.assertIsNone(Registration.objects.get(email="b@example.com").needs_bus)
        self.register(email="c@example.com", entity="AAM", car="yes", bus="yes")
        self.assertIsNone(Registration.objects.get(email="c@example.com").needs_bus)

    def test_rejects_bad_answers(self):
        self.assertEqual(self.errors(name="", email="nope", entity="X", car=""), {"name": "e_name", "email": "e_email", "entity": "e_pick", "car": "e_pick"})
        self.assertEqual(self.errors(name="Win at http://bad.example"), {"name": "e_name"})
        self.assertEqual(self.errors(zone="nowhere"), {"zone": "e_pick"})
        self.assertEqual(self.post(reverse("register_api"), [1]).status_code, 422)

    def test_page_shows_seats_left_and_no_vip(self):
        Zone.objects.filter(code="blue").update(capacity=1)
        self.person(zone=Zone.objects.get(code="blue"))
        zones = {z["id"]: z["left"] for z in self.client.get("/").context["cfg"]["zones"]}
        self.assertEqual(zones, {"blue": 0, "green": 1250, "purple": 1250, "red": 1250})
        self.assertEqual(self.client.get("/api/seats/").json(), zones)

    def test_vip_cannot_be_chosen_by_the_public(self):
        self.assertEqual(self.errors(zone="vip"), {"zone": "e_pick"})

    def test_full_zone(self):
        Zone.objects.filter(code="purple").update(capacity=1)
        self.register()
        self.assertEqual(self.errors(email="b@example.com"), {"zone": "e_full"})
        self.assertContains(self.client.get("/"), '"left": 0')

    def test_closed_and_domain_rules(self):
        Event.objects.update(allowed_domains="dmt.gov.ae\n@adm.gov.ae")
        self.assertEqual(self.errors(), {"email": "e_domain"})
        self.assertEqual(self.register(email="a@ADM.gov.ae").status_code, 200)
        Event.objects.update(registration_open=False)
        self.assertEqual(self.errors(email="b@adm.gov.ae"), {"form": "e_closed"})

    def test_registered_email_stops_at_the_first_step(self):
        def check(**changes):
            r = self.post(reverse("check_api"), {"name": "Sara Test", "email": "new@example.com", **changes})
            return r.status_code, r.json()
        self.assertEqual(check(), (200, {"ok": True}))
        self.assertEqual(Registration.objects.count(), 0)
        self.person()
        self.assertEqual(check(email=" SARA@example.com "), (422, {"errors": {"email": "e_dup"}}))
        self.assertEqual(check(name="x", email="bad"), (422, {"errors": {"name": "e_name", "email": "e_email"}}))
        Event.objects.update(allowed_domains="dmt.gov.ae")
        self.assertEqual(check(), (422, {"errors": {"email": "e_domain"}}))
        Event.objects.update(registration_open=False)
        self.assertEqual(check(), (422, {"errors": {"form": "e_closed"}}))

    def test_duplicate_resends_only_after_a_wait(self):
        reg = self.person(email_status="sent", email_sent_at=timezone.now())
        self.assertEqual(self.errors(), {"email": "e_dup"})
        reg.refresh_from_db()
        self.assertEqual(reg.email_status, "sent")
        Registration.objects.update(email_sent_at=timezone.now() - timedelta(hours=1))
        self.errors()
        reg.refresh_from_db()
        self.assertEqual((reg.email_status, Registration.objects.count()), ("pending", 1))

    def test_bots_filling_the_hidden_field_are_ignored(self):
        self.assertEqual(self.register(website="spam").status_code, 200)
        self.assertFalse(Registration.objects.exists())


class EmailTests(Base):
    def test_sends_qr_and_tracks_first_open(self):
        reg = self.person()
        self.assertEqual(mailer.send_due(), 1)
        self.assertEqual(mailer.send_due(), 0)
        msg = mail.outbox[0]
        html = msg.alternatives[0][0]
        self.assertEqual((msg.to, msg.subject), (["sara@example.com"], mailer.SUBJECT))
        for text in (reg.reg_id, "Dear Sara", "28 January", "from <b>9 AM</b>", ">\u200e9 AM</b>", "pleased to confirm", "28 يناير 2027", "«لمّتنا»", "cid:qr", str(reg.token)):
            self.assertIn(text, html)
        self.assertEqual(html.count(f">{reg.reg_id}<"), 1)  # the number is shown once
        self.assertEqual({a["Content-ID"] for a in msg.attachments}, {"<qr>", "<logo>", "<shapes>", "<date>", "<venue>"})
        url = reverse("opened", args=[reg.token])
        self.assertEqual(self.client.get(url)["Content-Type"], "image/gif")
        first = Registration.objects.get().email_opened_at
        self.client.get(url)
        self.assertIsNotNone(first)
        self.assertEqual(Registration.objects.get().email_opened_at, first)

    def test_entry_card_is_attached(self):
        for i, name in enumerate(("Sara Test", "محمد عبدالله الأحمد", "Şahin Łukasz", "李雷雷")):
            reg = self.person(full_name=name, email=f"c{i}@example.com")
            mailer.send_due()
            sent = mail.outbox[-1].message()
            self.assertEqual(sent.get_content_type(), "multipart/mixed")
            body, card = sent.get_payload()
            self.assertEqual(body.get_content_type(), "multipart/related")
            self.assertEqual((card.get_content_type(), card.get_filename()), ("image/png", f"Lamatna-{reg.reg_id}.png"))
            self.assertEqual(card.get_payload(decode=True)[:4], b"\x89PNG")

    def test_name_is_escaped(self):
        self.person(full_name='"Bob&"Co Test')
        mailer.send_due()
        self.assertIn("&quot;Bob&amp;&quot;Co", mail.outbox[0].alternatives[0][0])

    def test_failures_retry_then_give_up(self):
        reg = self.person()
        with mock.patch.object(mailer.EmailMultiAlternatives, "send", side_effect=smtplib.SMTPDataError(550, b"no")):
            for _ in range(6):
                Registration.objects.update(email_next_at=timezone.now())
                mailer.send_due()
            reg.refresh_from_db()
            self.assertEqual((reg.email_status, reg.email_attempts), ("failed", 6))
            self.assertEqual(mailer.send_due(), 0)

    @override_settings(EMAIL_HOST="mail.test", EMAIL_PER_MINUTE=100000)
    def test_registering_sends_without_the_worker(self):
        with mock.patch.object(mailer.threading, "Thread") as thread, self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.register().status_code, 200)
        thread.call_args.kwargs["target"]()
        self.assertEqual((len(mail.outbox), Registration.objects.get().email_status), (1, "sent"))
        thread.call_args.kwargs["target"]()
        self.assertEqual(len(mail.outbox), 1)

    def test_only_one_sender_at_a_time(self):
        self.person()
        mailer.cache.add(mailer.LOCK, 1, 60)
        with mock.patch.object(mailer.time, "sleep"):
            mailer._send_waiting()
        self.assertEqual(len(mail.outbox), 0)
        mailer.cache.delete(mailer.LOCK)
        mailer._send_waiting()
        self.assertEqual(len(mail.outbox), 1)

    def test_background_problem_is_shown_and_retried(self):
        self.person()
        with mock.patch.object(mailer, "get_connection") as conn, self.assertLogs(mailer.log, "ERROR"):
            conn.return_value.open.side_effect = OSError("down")
            mailer._send_waiting()
        reg = Registration.objects.get()
        self.assertEqual((reg.email_status, reg.email_attempts, reg.email_error), ("pending", 0, "Mail server: down"))
        Registration.objects.update(email_next_at=timezone.now())
        mailer._send_waiting()
        reg.refresh_from_db()
        self.assertEqual((reg.email_status, reg.email_error), ("sent", ""))

    def test_unreachable_server_costs_no_attempts(self):
        self.person()
        with mock.patch.object(mailer, "get_connection") as conn:
            conn.return_value.open.side_effect = OSError("down")
            with self.assertRaises(OSError):
                mailer.send_due()
        self.assertEqual(Registration.objects.get().email_attempts, 0)


class PortalTests(Base):
    def setUp(self):
        vip = Zone.objects.get(code="vip")
        self.a = self.person(full_name="=HYPERLINK(1)", email_opened_at=timezone.now(), email_status="sent", email_sent_at=timezone.now())
        self.b = self.person(full_name="Omar Bus", email="omar@example.com", entity="DRM", own_car=False, needs_bus=True, zone=vip)
        self.c = self.person(full_name="Mona None", email="mona@example.com", entity="ADM", own_car=False, checked_in_at=timezone.now(),
                             created_at=timezone.now() - timedelta(days=5))
        self.client.force_login(self.staff)

    def people(self, query=""):
        return self.client.get(reverse("people_api") + "?" + query).json()

    def names(self, query):
        return {r["name"] for r in self.people(query)["rows"]}

    def test_filters_combine(self):
        self.assertEqual(self.names("entity=DRM&entity=ADM"), {"Omar Bus", "Mona None"})
        self.assertEqual(self.names("entity=DRM&entity=ADM&travel=bus"), {"Omar Bus"})
        self.assertEqual(self.names("mail=open"), {"=HYPERLINK(1)"})
        self.assertEqual(self.names("arrival=in"), {"Mona None"})
        self.assertEqual(self.names("q=omar+vip"), set())
        self.assertEqual(self.names("q=" + self.b.reg_id.lower()), {"Omar Bus"})
        self.assertEqual(self.names("from=" + str(timezone.localdate() - timedelta(days=1))), {"=HYPERLINK(1)", "Omar Bus"})
        self.assertEqual(self.names("to=bad&limit=bad"), {"=HYPERLINK(1)", "Omar Bus", "Mona None"})

    def test_counts_show_what_each_option_would_add(self):
        d = self.people("entity=DRM")
        self.assertEqual((d["found"], d["total"]), (1, 3))
        self.assertEqual(d["counts"]["entity"], {"DMT": 1, "DRM": 1, "ADM": 1})
        self.assertEqual(d["counts"]["travel"], {"bus": 1})

    def test_overview_totals_add_up(self):
        d = self.client.get(reverse("overview_api")).json()
        self.assertEqual((d["total"], d["sent"], d["opened"], d["travel"]), (3, 1, 1, {"car": 1, "bus": 1, "none": 1}))
        self.assertEqual(sum(n for _, n in d["days"]), 3)

    def test_excel_files(self):
        r = self.client.get(reverse("attendees_file") + "?sort=name&entity=DMT&entity=DRM")
        rows = list(load_workbook(io.BytesIO(r.content)).active.iter_rows())
        self.assertEqual([c.value for c in rows[0]], ["Full name", "Work email address", "Entity / Affiliate", "Own car?", "Bus service?", "Seating zone", "Registration ID"])
        self.assertEqual((rows[1][0].value, rows[1][0].data_type), ("=HYPERLINK(1)", "s"))
        self.assertEqual([c.value for c in rows[2]][2:6], ["DRM", "No", "Yes", "VIP / VVIP"])
        opens = list(load_workbook(io.BytesIO(self.client.get(reverse("opens_file")).content)).active.values)
        self.assertEqual((len(opens), opens[1][1:3]), (2, ("sara@example.com", "open")))

    def arrivals(self, query=""):
        return self.client.get(reverse("arrivals_api") + "?" + query).json()

    def test_checked_in_list_shows_only_scanned_guests_newest_first(self):
        d = self.arrivals()
        self.assertEqual((d["total"], d["guests"], [r["name"] for r in d["rows"]]), (1, 3, ["Mona None"]))
        when = datetime(2027, 1, 28, 5, 7, tzinfo=dt_timezone.utc)  # 09:07 in Abu Dhabi
        Registration.objects.filter(pk=self.c.pk).update(checked_in_at=when, checked_in_desk="Desk 2", checked_in_by=self.desk)
        Registration.objects.filter(pk=self.b.pk).update(checked_in_at=when + timedelta(minutes=1))
        rows = self.arrivals()["rows"]
        self.assertEqual([r["name"] for r in rows], ["Omar Bus", "Mona None"])
        self.assertEqual({k: rows[1][k] for k in ("time", "day", "desk", "by")}, {"time": "09:07", "day": "28 Jan 2027", "desk": "Desk 2", "by": self.desk.username})
        for query, names in (("zone=vip", ["Omar Bus"]), ("q=none+mona", ["Mona None"]), ("q=desk+2", ["Mona None"]), ("q=desk+mona", []), ("q=" + self.b.reg_id, ["Omar Bus"]), ("q=nobody", []), ("limit=1", ["Omar Bus"])):
            self.assertEqual([r["name"] for r in self.arrivals(query)["rows"]], names, query)
        book = list(load_workbook(io.BytesIO(self.client.get(reverse("arrivals_file") + "?q=mona").content)).active.values)
        self.assertEqual((len(book), book[1][0], book[1][5], book[1][6]), (2, "Mona None", datetime(2027, 1, 28, 9, 7), "Desk 2"))
        self.post(reverse("person_api", args=[self.c.pk]), {"action": "undo_checkin"})
        self.assertEqual([r["name"] for r in self.arrivals()["rows"]], ["Omar Bus"])

    def test_checked_in_list_needs_portal_access(self):
        self.client.force_login(self.desk)
        for name in ("arrivals_api", "arrivals_file"):
            self.assertIn(self.client.get(reverse(name)).status_code, (302, 401, 403), name)

    def test_person_actions(self):
        url = reverse("person_api", args=[self.a.pk])
        self.assertEqual(self.post(url, {"action": "zone", "zone": "vip"}).json()["zone"], "vip")
        self.assertEqual(self.post(url, {"action": "zone", "zone": "x"}).status_code, 404)
        self.post(url, {"action": "resend"})
        self.a.refresh_from_db()
        self.assertEqual(self.a.email_status, "pending")
        self.assertEqual(self.post(reverse("person_api", args=[self.c.pk]), {"action": "undo_checkin"}).json()["arrived"], "")
        self.assertEqual(self.client.get(reverse("qr_image", args=[self.a.pk]))["Content-Type"], "image/png")


class CheckInTests(Base):
    def setUp(self):
        self.reg = self.person()
        self.client.force_login(self.desk)

    def scan(self, code=None, ref="r1", desk="Desk 1"):
        return self.post(reverse("scan_api"), {"code": code or self.reg.qr_text, "ref": ref, "desk": desk}).json()

    def test_first_scan_wins(self):
        first = self.scan(self.reg.qr_text.lower() + "\n")
        self.assertEqual((first["status"], first["zone"], first["count"]), ("ok", "purple", 1))
        second = self.scan(ref="r2", desk="Desk 2")
        self.assertEqual((second["status"], second["desk"], second["count"]), ("used", "Desk 1", 1))

    def test_repeating_a_lost_answer_is_not_already_used(self):
        self.scan(ref="same")
        self.assertEqual(self.scan(ref="same")["status"], "ok")
        self.assertEqual(self.scan(ref="")["status"], "used")

    def test_unknown_code(self):
        self.assertEqual(self.scan("LMNOPE")["status"], "unknown")

    def test_number_alone_works_only_when_typed(self):
        number = self.reg.reg_id
        for code in (number, number + "-", number + "-00000000"):
            self.assertEqual(self.scan(code)["status"], "unknown", code)
        self.assertEqual(self.post(reverse("scan_api"), {"code": number + "-00000000", "typed": True}).json()["status"], "unknown")
        self.assertEqual(self.post(reverse("scan_api"), {"code": number, "typed": True}).json()["status"], "ok")

    def test_codes_sent_before_the_4_digit_numbers_still_work(self):
        self.person(email="old@example.com", reg_id="LMTKLKYEK")
        self.assertEqual(self.scan("LMTKLKYEK")["status"], "ok")


class AccessTests(Base):
    PORTAL = ["portal", "overview_api", "live_api", "people_api", "attendees_file", "opens_file"]

    def test_strangers_see_nothing(self):
        reg = self.person()
        for name in self.PORTAL + ["scan", "scan_api"]:
            self.assertIn(self.client.get(reverse(name)).status_code, (302, 401), name)
        for name in ("person_api", "qr_image"):
            self.assertEqual(self.client.get(reverse(name, args=[reg.pk])).status_code, 401)

    def test_check_in_staff_cannot_open_the_portal(self):
        reg = self.person()
        self.client.force_login(self.desk)
        for name in self.PORTAL:
            self.assertEqual(self.client.get(reverse(name)).status_code, 403, name)
        self.assertEqual(self.client.get(reverse("person_api", args=[reg.pk])).status_code, 403)
        self.assertRedirects(self.client.get(reverse("go")), reverse("scan"))

    @override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "signin"}})
    def test_sign_in_locks_after_repeated_failures(self):
        for _ in range(8):
            self.assertEqual(self.client.post(reverse("login"), {"username": "desk", "password": "bad"}).status_code, 200)
        r = self.client.post(reverse("login"), {"username": "desk", "password": "x"})
        self.assertContains(r, "Too many attempts", status_code=429)

    def test_pages_render(self):
        self.assertContains(self.client.get("/"), "register.js")
        self.client.force_login(self.staff)
        self.assertContains(self.client.get(reverse("portal")), "portal.js")
        self.assertContains(self.client.get(reverse("scan")), "scan.js")
        self.assertEqual(self.client.get("/healthz").content, b"ok")


class GreetingTests(TestCase):
    def test_name_starts_with_a_capital(self):
        for typed, shown in (("sara ali", "Sara"), ("SARA ALI", "Sara"), ("McKay Lee", "McKay"), ("al-amin x", "Al-amin"), ("سارة علي", "سارة")):
            self.assertEqual(mailer.first_name(Registration(full_name=typed)), shown)
