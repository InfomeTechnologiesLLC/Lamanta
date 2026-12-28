import uuid
from datetime import date, datetime, time, timedelta
from unittest import mock

from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Group, User
from django.core import mail
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from . import mailer
from .models import Delivery, Event, Registration, Reminder, Zone
from .tests import Base

FORM = {"name": "Omar Walkin", "email": "Omar@other.com", "entity": "DRM", "car": "no", "bus": "yes", "zone": "vip"}
TEXT = {"subject": "See you\nsoon", "text_en": "First <b>line\n\nSecond line", "text_ar": "تذكير"}


@override_settings(EMAIL_HOST="mail.test")
class StaffBase(Base):
    def setUp(self):
        self.client.force_login(self.staff)

    def crowd(self, n=3, **changes):
        return [self.person(full_name=f"Guest {i}", email=f"g{i}@example.com", email_status="sent", email_sent_at=timezone.now(), **changes) for i in range(n)]

    def call(self, name, data, status=200, **kwargs):
        r = self.post(reverse(name, **kwargs), data)
        self.assertEqual(r.status_code, status, r.content[:300])
        return r.json()


class PersonTests(StaffBase):
    def test_add_with_email(self):
        Event.objects.update(allowed_domains="dmt.gov.ae", registration_open=False)  # neither limits staff
        d = self.call("add_person", {**FORM, "send": True})
        self.assertEqual((d["email"], d["zone"], d["travel"], d["mail"], d["arrived"]), ("omar@other.com", "vip", "bus", "pending", ""))
        self.assertEqual((d["history"][0]["what"], d["history"][0]["who"]), ("Added in the portal", "portal"))

    def test_walk_in_without_email(self):
        d = self.call("add_person", {**FORM, "here": True})
        self.assertEqual((d["mail"], d["desk"]), ("none", "Portal"))
        self.assertEqual(mailer.send_due(), 0)

    def test_add_reports_mistakes(self):
        self.person(email="omar@other.com")
        self.assertEqual(self.call("add_person", {**FORM, "zone": "", "bus": ""}, 422)["errors"], {"zone": "e_pick", "email": "e_dup", "bus": "e_pick"})

    def test_edit_keeps_email_status_unless_address_changes(self):
        reg = self.crowd(1)[0]
        Registration.objects.update(email_opened_at=timezone.now())
        form = {"action": "edit", "name": "New Name", "email": reg.email, "entity": "DMT", "car": "yes", "zone": "purple"}
        d = self.call("person_api", form, args=[reg.pk])
        self.assertEqual((d["name"], d["mail"], d["id"], d["history"][0]["what"]), ("New Name", "open", reg.reg_id, "Name: Guest 0 → New Name"))
        d = self.call("person_api", {**form, "email": "new@example.com"}, args=[reg.pk])
        self.assertEqual((d["mail"], d["sent"], d["id"]), ("pending", "", reg.reg_id))
        self.assertNotEqual(Registration.objects.get().token, reg.token)

    def test_edit_cannot_take_someone_elses_email(self):
        a, b = self.crowd(2)
        form = {"action": "edit", "name": "New Name", "email": a.email, "entity": "DMT", "car": "yes", "zone": "purple"}
        self.assertEqual(self.call("person_api", form, 422, args=[b.pk])["errors"], {"email": "e_dup"})


class DeleteTests(StaffBase):
    def test_event_manager_deletes_for_good(self):
        r, other = self.crowd(2)
        reminder = Reminder.objects.create(subject="Hi", text_en="Hi", ref=uuid.uuid4())
        Delivery.objects.create(reminder=reminder, registration=r)
        self.call("person_api", {"action": "resend"}, kwargs={"pk": r.pk})
        manager = User.objects.create_user("boss2", password="x")
        manager.groups.add(Group.objects.get(name="Event managers"))
        self.client.force_login(manager)
        self.assertEqual(self.call("person_api", {"action": "delete"}, kwargs={"pk": r.pk}), {"deleted": True})
        self.assertEqual(list(Registration.objects.all()), [other])
        self.assertFalse(Delivery.objects.exists())
        self.assertFalse(LogEntry.objects.filter(object_id=str(r.pk), content_type__model="registration").exists())
        log = self.client.get(reverse("settings_api")).json()["history"][0]
        self.assertEqual((log["what"], log["who"]), (f"Guest deleted: Guest 0 ({r.reg_id}, {r.zone})", "boss2"))
        self.assertEqual(self.post(reverse("person_api", kwargs={"pk": r.pk}), {"action": "delete"}).status_code, 404)

    def test_portal_staff_cannot(self):
        r = self.person()
        self.call("person_api", {"action": "delete"}, 403, kwargs={"pk": r.pk})
        self.assertTrue(Registration.objects.filter(pk=r.pk).exists())
        self.assertContains(self.client.get(reverse("portal")), '"canDelete": false')


class BulkTests(StaffBase):
    def test_zone_for_ticked_people(self):
        a, b, c = self.crowd()
        Registration.objects.filter(pk=b.pk).update(zone=Zone.objects.get(code="blue"))
        d = self.call("bulk", {"action": "zone", "zone": "blue", "pks": [a.pk, b.pk], "send": True})
        self.assertEqual(d["count"], 1)
        self.assertEqual(list(Registration.objects.order_by("pk").values_list("zone__code", "email_status")), [("blue", "pending"), ("blue", "sent"), ("purple", "sent")])
        self.assertEqual(self.client.get(reverse("person_api", args=[a.pk])).json()["history"][0]["what"], "Zone changed from Purple Zone to Blue Zone")

    def test_resend_to_a_filter(self):
        self.crowd(3)
        self.person(email="adm@example.com", entity="ADM", email_status="sent")
        self.assertEqual(self.call("bulk", {"action": "resend", "filter": "entity=DMT", "expect": 3})["count"], 3)
        self.assertEqual(Registration.objects.filter(email_status="pending").count(), 3)

    def test_refuses_when_the_list_changed(self):
        self.crowd(3)
        self.assertEqual(self.call("bulk", {"action": "resend", "filter": "", "expect": 2}, 409)["count"], 3)
        self.call("bulk", {"action": "resend", "filter": ""}, 409)
        self.call("bulk", {"action": "resend", "pks": []}, 422)
        self.assertFalse(Registration.objects.filter(email_status="pending").exists())

    @override_settings(EMAIL_PER_MINUTE=2)
    def test_check_estimates_time(self):
        self.crowd(3)
        self.assertEqual(self.call("bulk", {"action": "check", "filter": "", "expect": 3}), {"count": 3, "minutes": 2})


class ReminderTests(StaffBase):
    def send(self, pks, **changes):
        return self.call("remind", {"action": "send", "ref": str(uuid.uuid4()), "pks": pks, **TEXT, **changes})

    def test_sends_after_confirmations(self):
        self.crowd(2)
        self.send([r.pk for r in Registration.objects.all()])
        self.person(full_name="New Guest", email="new@example.com")
        self.assertEqual([mailer.send_due(), mailer.send_due(), mailer.send_due()], [1, 2, 0])
        self.assertEqual([m.to[0] for m in mail.outbox][0], "new@example.com")
        msg = mail.outbox[1]
        html = msg.alternatives[0][0]
        self.assertEqual(msg.subject, "See you soon")
        for text in ("Dear Guest", "First &lt;b&gt;line</p>", "Second line", "تذكير", "cid:qr"):
            self.assertIn(text, html)
        self.assertNotIn("pleased to confirm", html)
        self.assertEqual(self.client.get(reverse("reminders_api")).json()["rows"][0]["sent"], 2)

    def test_same_click_twice_sends_once(self):
        pks, ref = [r.pk for r in self.crowd(2)], str(uuid.uuid4())
        self.send(pks, ref=ref)
        self.assertEqual(self.send(pks, ref=ref)["count"], 2)
        self.assertEqual((Reminder.objects.count(), Delivery.objects.count()), (1, 2))

    def test_stop(self):
        self.send([r.pk for r in self.crowd(12)])
        mailer.send_due()
        row = self.call("reminders_api", {"cancel": Reminder.objects.get().pk})["rows"][0]
        self.assertEqual((row["total"], row["sent"], row["waiting"], row["stopped"]), (12, 10, 0, 2))
        self.assertEqual(mailer.send_due(), 0)

    def test_stopping_during_a_send_does_not_break_the_worker(self):
        self.send([r.pk for r in self.crowd(2)])
        with mock.patch.object(mailer.EmailMultiAlternatives, "send", side_effect=lambda: Delivery.objects.all().delete()):
            self.assertEqual(mailer.send_due(), 2)

    def test_preview_and_test_reach_no_guests(self):
        self.crowd(1)
        html = self.call("remind", {"action": "preview", **TEXT})["html"]
        self.assertIn("Dear Sara", html)
        self.assertNotIn("cid:", html)
        self.call("remind", {"action": "test", "to": "me@example.com", **TEXT})
        self.assertEqual([m.to for m in mail.outbox], [["me@example.com"]])
        self.call("remind", {"action": "test", "to": "nope", **TEXT}, 422)
        self.assertFalse(Reminder.objects.exists())

    def test_needs_a_message(self):
        self.assertEqual(set(self.call("remind", {"action": "send", "subject": " ", "text_en": ""}, 422)["errors"]), {"subject", "text_en"})


class ReportTests(StaffBase):
    def test_page_and_email_show_the_same_totals(self):
        self.crowd(3)
        self.person(full_name="Bus", email="bus@example.com", entity="DRM", own_car=False, needs_bus=True)
        page = self.client.get(reverse("report"))
        self.assertContains(page, "Daily Summary Report")
        self.assertContains(page, "75.0%")
        self.assertContains(page, "<td>1,250</td><td>4</td><td>1,246</td>", html=False)
        self.call("report_api", {"action": "send", "emails": "a@example.com; b@example.com"})
        self.assertEqual(mail.outbox[0].to, ["a@example.com", "b@example.com"])
        self.assertIn("75.0%", mail.outbox[0].alternatives[0][0])
        self.assertNotIn("Guest 0", mail.outbox[0].alternatives[0][0])

    def test_empty_event(self):
        self.assertEqual(self.client.get(reverse("report")).status_code, 200)

    def test_settings_are_checked(self):
        self.call("report_api", {"emails": "nope", "hour": 8}, 422)
        self.call("report_api", {"emails": "", "hour": 8, "daily": True}, 422)
        self.call("report_api", {"emails": "a@example.com", "hour": 30, "daily": True}, 422)

    def at(self, day, hour):
        moment = timezone.make_aware(datetime.combine(day, time(hour, 5)))
        return mock.patch("django.utils.timezone.now", return_value=moment)

    def test_daily_email_goes_once_a_day_until_the_event(self):
        day = date(2027, 1, 26)
        with self.at(day, 10):  # 8:00 has passed, so it starts tomorrow
            self.client.force_login(self.staff)
            self.call("report_api", {"emails": "a@example.com", "hour": 8, "daily": True})
            self.assertFalse(mailer.send_report_due())
        for offset, hour, sent in ((1, 7, False), (1, 8, True), (1, 9, False), (2, 8, True), (3, 8, False)):
            with self.at(day + timedelta(days=offset), hour):
                self.assertEqual(mailer.send_report_due(), sent, (offset, hour))
        self.assertEqual(len(mail.outbox), 2)

    def test_a_failed_report_is_tried_again(self):
        Event.objects.update(report_emails="a@example.com", report_daily=True, report_time=time(0))
        with mock.patch.object(mailer.EmailMultiAlternatives, "send", side_effect=OSError("down")), self.assertRaises(OSError):
            mailer.send_report_due()
        self.assertTrue(mailer.send_report_due())


class StaffAccessTests(StaffBase):
    @override_settings(EMAIL_HOST="", DEBUG=False)
    def test_says_when_email_is_not_set_up(self):
        self.assertIn("set up", self.call("report_api", {"action": "send", "emails": "a@example.com"}, 503)["error"])

    def test_only_portal_staff(self):
        names = ["add_person", "bulk", "remind", "reminders_api", "report_api", "zones_api"]
        for user, status in ((self.desk, 403), (None, 401)):
            self.client.logout()
            if user:
                self.client.force_login(user)
            for name in names:
                self.assertEqual(self.post(reverse(name), {}).status_code, status, name)
            self.assertIn(self.client.get(reverse("report")).status_code, (302, 403))


class SettingsTests(StaffBase):
    def setUp(self):
        super().setUp()
        self.staff.groups.add(Group.objects.get(name="Event managers"))
        self.url = reverse("settings_api")

    def test_plain_portal_staff_cannot_change_settings(self):
        self.staff.groups.remove(Group.objects.get(name="Event managers"))
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.post(self.url, {"action": "open", "open": True}).status_code, 403)
        self.assertNotContains(self.client.get(reverse("portal")), 'data-tab="settings"')

    def test_open_and_close_registration(self):
        Event.objects.update(registration_open=False)
        self.assertContains(self.client.get(reverse("portal")), 'data-tab="settings"')
        d = self.call("settings_api", {"action": "open", "open": True})
        self.assertTrue(d["open"] and Event.current().registration_open)
        self.assertEqual((d["history"][0]["what"], d["history"][0]["who"]), ("Registration opened", "portal"))
        self.assertContains(self.client.get("/"), "data-next data-t=\"start\">", html=False)

    def test_event_details(self):
        form = {"action": "event", "date": "2027-02-03", "time": "09:30", "venue_en": "  Etihad   Arena ", "venue_ar": "الاتحاد أرينا", "domains": "@DMT.gov.ae\nadm.gov.ae, dmt.gov.ae"}
        d = self.call("settings_api", form)
        e = Event.current()
        self.assertEqual((e.date, e.start_time, e.venue_en, e.allowed_domains), (date(2027, 2, 3), time(9, 30), "Etihad Arena", "dmt.gov.ae\nadm.gov.ae"))
        self.assertEqual((d["date"], d["time"], d["domains"]), ("2027-02-03", "09:30", "adm.gov.ae\ndmt.gov.ae"))
        self.assertIn("Date: 2027-01-28 → 2027-02-03", d["history"][0]["what"])

    def test_event_details_mistakes(self):
        d = self.call("settings_api", {"action": "event", "date": "soon", "time": "", "venue_en": "", "venue_ar": "x", "domains": "dmt gov"}, 422)
        self.assertEqual(set(d["errors"]), {"date", "time", "venue_en", "domains"})
        self.assertEqual(Event.current().date, date(2027, 1, 28))

    def zones(self, **changes):
        rows = [{"id": z.code, "en": z.name_en, "ar": z.name_ar, "capacity": z.capacity, "public": z.public} for z in Zone.objects.all()]
        for row in rows:
            row.update(changes.get(row["id"], {}))
        return {"action": "zones", "zones": rows}

    def test_zones(self):
        d = self.call("settings_api", self.zones(blue={"en": "Blue Zone A", "capacity": ""}, vip={"capacity": "40", "public": True}))
        blue, vip = Zone.objects.get(code="blue"), Zone.objects.get(code="vip")
        self.assertEqual((blue.name_en, blue.capacity, vip.capacity, vip.public), ("Blue Zone A", None, 40, True))
        self.assertIn("Blue Zone: seats 1250 → no limit", d["history"][0]["what"])

    def test_zones_cannot_go_below_seats_taken_or_hide_every_zone(self):
        self.crowd(3, zone=Zone.objects.get(code="red"))
        d = self.call("settings_api", self.zones(red={"capacity": "2"}, green={"en": ""}), 422)
        self.assertEqual(set(d["errors"]), {"red", "green"})
        hidden = {code: {"public": False} for code in ("blue", "green", "purple", "red")}
        self.assertEqual(self.call("settings_api", self.zones(**hidden), 422)["errors"], {"form": "Guests need at least one zone they can choose."})
        self.assertEqual(Zone.objects.get(code="red").capacity, 1250)


class AccountTests(StaffBase):
    GOOD = "tulip-river-92"

    def setUp(self):
        super().setUp()
        self.staff.groups.add(Group.objects.get(name="Event managers"))

    def add(self, name="desk1", role="Check-in staff", status=200, password=None):
        return self.call("accounts_api", {"action": "add", "name": name, "password": self.GOOD if password is None else password, "role": role}, status)

    def change(self, user, status=200, **data):
        return self.call("accounts_api", {"pk": user.pk, **data}, status)

    def test_only_event_managers(self):
        self.staff.groups.remove(Group.objects.get(name="Event managers"))
        self.assertEqual(self.client.get(reverse("accounts_api")).status_code, 403)
        self.add(status=403)
        self.assertFalse(User.objects.filter(username="desk1").exists())

    def test_new_scanner_login_works_and_opens_only_the_scanner(self):
        d = self.add()
        u = User.objects.get(username="desk1")
        self.assertEqual((u.is_staff, u.is_superuser, [g.name for g in u.groups.all()]), (False, False, ["Check-in staff"]))
        self.assertIn("desk1", [r["name"] for r in d["rows"]])
        history = self.client.get(reverse("settings_api")).json()["history"][0]["what"]
        self.assertEqual(history, "Account desk1 created, Check-in staff")
        self.client.logout()
        r = self.client.post(reverse("login"), {"username": "desk1", "password": self.GOOD}, follow=True)
        self.assertEqual(r.redirect_chain[-1][0], reverse("scan"))
        self.assertEqual(self.client.get(reverse("portal")).status_code, 403)

    def test_mistakes(self):
        self.add()
        self.assertIn("taken", self.add(name="DESK1", status=422)["error"])
        self.assertIn("username", self.add(name="desk 2", status=422)["error"])
        self.assertIn("username", self.add(name="", status=422)["error"])
        self.assertIn("10", self.add(name="desk2", password="short1", status=422)["error"])
        self.add(name="desk2", role="Superuser", status=422)
        self.add(name="desk2", role=["Portal staff"], status=422)
        self.assertFalse(User.objects.filter(username="desk2").exists())

    def test_change_access_password_and_turn_off(self):
        self.add()
        u = User.objects.get(username="desk1")
        self.change(u, action="role", role="Portal staff")
        self.assertEqual([g.name for g in u.groups.all()], ["Portal staff"])
        self.change(u, action="password", password="maple-stone-47")
        u.refresh_from_db()
        self.assertTrue(u.check_password("maple-stone-47"))
        self.change(u, action="password", password="123", status=422)
        self.change(u, action="active", active=False)
        self.client.logout()
        self.assertFalse(self.client.login(username="desk1", password="maple-stone-47"))

    def test_admin_accounts_and_own_access_are_protected(self):
        boss = User.objects.create_superuser("boss", password=self.GOOD)
        helper = User.objects.create_user("helper", password=self.GOOD, is_staff=True)
        for user in (boss, helper):
            for data in ({"action": "password", "password": "maple-stone-47"}, {"action": "active", "active": False}, {"action": "role", "role": "Portal staff"}):
                self.change(user, status=403, **data)
            user.refresh_from_db()
            self.assertTrue(user.is_active and user.check_password(self.GOOD))
        self.change(self.staff, action="active", active=False, status=422)
        self.change(self.staff, action="role", role="Check-in staff", status=422)
        self.change(self.staff, action="password", password="maple-stone-47")
        self.assertEqual(self.client.get(reverse("accounts_api")).status_code, 200)  # still signed in

    def test_login_without_access_can_sign_out(self):
        self.client.force_login(User.objects.create_user("nobody", password=self.GOOD))
        page = self.client.get(reverse("scan"))
        self.assertContains(page, "nobody", status_code=403)
        self.assertContains(page, f'action="{reverse("logout")}"', status_code=403)
