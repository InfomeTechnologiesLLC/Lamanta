from django.contrib import admin
from django.urls import include, path

admin.site.site_header = admin.site.site_title = "Lamatna settings"
admin.site.index_title = "Event settings and records"
urlpatterns = [path("admin/", admin.site.urls), path("", include("registration.urls"))]
