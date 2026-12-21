from django.contrib import admin

from .models import Event, Registration, Zone


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ["__str__", "venue_en", "registration_open"]

    def has_add_permission(self, request):
        return not Event.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Zone)
class ZoneAdmin(admin.ModelAdmin):
    list_display = ["name_en", "name_ar", "color", "capacity", "public"]
    list_editable = ["capacity", "public"]

    def get_readonly_fields(self, request, obj=None):
        return ["code"] if obj else []  # the arena map is drawn by code


@admin.action(description="Send the confirmation email again")
def resend(modeladmin, request, queryset):
    for reg in queryset:
        reg.queue_email()
    modeladmin.message_user(request, f"{len(queryset)} emails are waiting to send.")


@admin.register(Registration)
class RegistrationAdmin(admin.ModelAdmin):
    list_display = ["full_name", "email", "entity", "zone", "reg_id", "email_status", "checked_in_at"]
    list_filter = ["entity", "zone", "email_status", "own_car", "needs_bus"]
    search_fields = ["full_name", "email", "reg_id"]
    readonly_fields = ["reg_id", "created_at", "email_status", "email_error", "email_sent_at", "email_opened_at",
                       "checked_in_at", "checked_in_by", "checked_in_desk"]
    actions = [resend]
