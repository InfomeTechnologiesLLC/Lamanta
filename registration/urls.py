from django.contrib.auth.views import LogoutView
from django.urls import path

from . import staff, views

urlpatterns = [
    path("", views.register_page, name="register"),
    path("api/register/", views.register_api, name="register_api"),
    path("api/check/", views.check_api, name="check_api"),
    path("api/seats/", views.seats_api, name="seats_api"),
    path("e/<uuid:token>.gif", views.opened, name="opened"),
    path("healthz", views.health),
    path("login/", views.SignIn.as_view(), name="login"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("go/", views.go, name="go"),
    path("portal/", views.portal, name="portal"),
    path("portal/api/overview/", views.overview_api, name="overview_api"),
    path("portal/api/live/", views.live_api, name="live_api"),
    path("portal/api/arrivals/", views.arrivals_api, name="arrivals_api"),
    path("portal/api/people/", views.people_api, name="people_api"),
    path("portal/api/people/add/", staff.add_person, name="add_person"),
    path("portal/api/people/<int:pk>/", views.person_api, name="person_api"),
    path("portal/api/zones/", staff.zones_api, name="zones_api"),
    path("portal/api/bulk/", staff.bulk, name="bulk"),
    path("portal/api/remind/", staff.remind, name="remind"),
    path("portal/api/reminders/", staff.reminders_api, name="reminders_api"),
    path("portal/api/settings/", staff.settings_api, name="settings_api"),
    path("portal/api/accounts/", staff.accounts_api, name="accounts_api"),
    path("portal/api/report/", staff.report_api, name="report_api"),
    path("portal/report/", staff.report, name="report"),
    path("portal/qr/<int:pk>.png", views.qr_image, name="qr_image"),
    path("portal/attendees.xlsx", views.attendees_file, name="attendees_file"),
    path("portal/checked-in.xlsx", views.arrivals_file, name="arrivals_file"),
    path("portal/email-opens.xlsx", views.opens_file, name="opens_file"),
    path("scan/", views.scan, name="scan"),
    path("scan/api/", views.scan_api, name="scan_api"),
]
