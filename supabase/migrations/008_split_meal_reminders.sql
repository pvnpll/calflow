-- Add separate Breakfast (10:00), Lunch (15:00), and Dinner (22:00) reminder preferences.

ALTER TABLE cf_notification_preferences
  ADD COLUMN IF NOT EXISTS breakfast_reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS breakfast_reminder_time text NOT NULL DEFAULT '10:00',
  ADD COLUMN IF NOT EXISTS last_breakfast_reminded_date date,
  ADD COLUMN IF NOT EXISTS lunch_reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS lunch_reminder_time text NOT NULL DEFAULT '15:00',
  ADD COLUMN IF NOT EXISTS last_lunch_reminded_date date,
  ADD COLUMN IF NOT EXISTS dinner_reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS dinner_reminder_time text NOT NULL DEFAULT '22:00',
  ADD COLUMN IF NOT EXISTS last_dinner_reminded_date date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cf_notification_preferences_breakfast_time_check'
  ) THEN
    ALTER TABLE cf_notification_preferences
      ADD CONSTRAINT cf_notification_preferences_breakfast_time_check
      CHECK (breakfast_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cf_notification_preferences_lunch_time_check'
  ) THEN
    ALTER TABLE cf_notification_preferences
      ADD CONSTRAINT cf_notification_preferences_lunch_time_check
      CHECK (lunch_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cf_notification_preferences_dinner_time_check'
  ) THEN
    ALTER TABLE cf_notification_preferences
      ADD CONSTRAINT cf_notification_preferences_dinner_time_check
      CHECK (dinner_reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_cf_notification_prefs_meals_active
  ON cf_notification_preferences (user_id)
  WHERE notifications_enabled = true
    AND (
      breakfast_reminder_enabled = true
      OR lunch_reminder_enabled = true
      OR dinner_reminder_enabled = true
    );
