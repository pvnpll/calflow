-- Daily end-of-day meal reminder preferences for CalFlow (prefixed with cf_).

ALTER TABLE cf_notification_preferences
  ADD COLUMN IF NOT EXISTS meal_reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS meal_reminder_time text NOT NULL DEFAULT '22:00',
  ADD COLUMN IF NOT EXISTS last_meal_reminded_date date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'cf_notification_preferences_meal_reminder_time_check'
  ) THEN
    ALTER TABLE cf_notification_preferences
      ADD CONSTRAINT cf_notification_preferences_meal_reminder_time_check
      CHECK (meal_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cf_notification_prefs_meal_active
  ON cf_notification_preferences (last_meal_reminded_date)
  WHERE notifications_enabled = true AND meal_reminder_enabled = true;
