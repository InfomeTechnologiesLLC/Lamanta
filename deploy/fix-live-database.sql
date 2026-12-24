-- Finishes setting up a database where only "manage.py migrate" was run.
-- phpMyAdmin: choose the app's database, open the SQL tab, paste all of this, press Go.
-- Safe to run again. Doesn't change or delete any registrations.

-- 1. The table that sign-in needs (same as: manage.py createcachetable)
CREATE TABLE IF NOT EXISTS `app_cache` (
  `cache_key` varchar(255) NOT NULL,
  `value` longtext NOT NULL,
  `expires` datetime(6) NOT NULL,
  PRIMARY KEY (`cache_key`),
  KEY `app_cache_expires` (`expires`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Let the change history and staff names hold Arabic
ALTER TABLE `django_admin_log` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `auth_user` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `auth_group` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3. The staff groups (same as: manage.py setup_roles)
INSERT IGNORE INTO `auth_group` (`name`) VALUES ('Event managers'), ('Portal staff'), ('Check-in staff');
INSERT IGNORE INTO `auth_group_permissions` (`group_id`, `permission_id`)
SELECT g.`id`, p.`id`
FROM `auth_group` g
JOIN `auth_permission` p
JOIN `django_content_type` c ON c.`id` = p.`content_type_id` AND c.`app_label` = 'registration'
WHERE (g.`name` = 'Event managers' AND p.`codename` IN ('use_portal', 'check_in', 'manage_event'))
   OR (g.`name` = 'Portal staff' AND p.`codename` IN ('use_portal', 'check_in'))
   OR (g.`name` = 'Check-in staff' AND p.`codename` = 'check_in');
