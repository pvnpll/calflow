-- Notification preferences and Web Push subscriptions for CalFlow (prefixed with cf_).

CREATE TABLE IF NOT EXISTS cf_notification_preferences (
    user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
    notifications_enabled boolean NOT NULL DEFAULT false,
    water_reminder_enabled boolean NOT NULL DEFAULT false,
    water_interval_minutes int NOT NULL DEFAULT 60 CHECK (water_interval_minutes IN (30, 60, 90, 120, 180, 240)),
    quiet_hours_enabled boolean NOT NULL DEFAULT true,
    quiet_hours_start text NOT NULL DEFAULT '22:00' CHECK (quiet_hours_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    quiet_hours_end text NOT NULL DEFAULT '08:00' CHECK (quiet_hours_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    skip_if_goal_met boolean NOT NULL DEFAULT true,
    last_water_reminded_at timestamptz,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cf_push_subscriptions (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
    endpoint text NOT NULL UNIQUE,
    p256dh text NOT NULL,
    auth text NOT NULL,
    user_agent text,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cf_notification_prefs_active
    ON cf_notification_preferences (last_water_reminded_at)
    WHERE notifications_enabled = true AND water_reminder_enabled = true;

CREATE INDEX IF NOT EXISTS idx_cf_push_subscriptions_user
    ON cf_push_subscriptions (user_id);

DROP TRIGGER IF EXISTS trigger_cf_notification_preferences_updated_at ON cf_notification_preferences;
CREATE TRIGGER trigger_cf_notification_preferences_updated_at
    BEFORE UPDATE ON cf_notification_preferences
    FOR EACH ROW EXECUTE FUNCTION cf_update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_cf_push_subscriptions_updated_at ON cf_push_subscriptions;
CREATE TRIGGER trigger_cf_push_subscriptions_updated_at
    BEFORE UPDATE ON cf_push_subscriptions
    FOR EACH ROW EXECUTE FUNCTION cf_update_updated_at_column();

ALTER TABLE cf_notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE cf_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cf_notification_preferences_select" ON cf_notification_preferences;
CREATE POLICY "cf_notification_preferences_select" ON cf_notification_preferences
    FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_notification_preferences_insert" ON cf_notification_preferences;
CREATE POLICY "cf_notification_preferences_insert" ON cf_notification_preferences
    FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_notification_preferences_update" ON cf_notification_preferences;
CREATE POLICY "cf_notification_preferences_update" ON cf_notification_preferences
    FOR UPDATE TO authenticated
    USING ((select auth.uid()) = user_id)
    WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_notification_preferences_delete" ON cf_notification_preferences;
CREATE POLICY "cf_notification_preferences_delete" ON cf_notification_preferences
    FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_push_subscriptions_select" ON cf_push_subscriptions;
CREATE POLICY "cf_push_subscriptions_select" ON cf_push_subscriptions
    FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_push_subscriptions_insert" ON cf_push_subscriptions;
CREATE POLICY "cf_push_subscriptions_insert" ON cf_push_subscriptions
    FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_push_subscriptions_update" ON cf_push_subscriptions;
CREATE POLICY "cf_push_subscriptions_update" ON cf_push_subscriptions
    FOR UPDATE TO authenticated
    USING ((select auth.uid()) = user_id)
    WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "cf_push_subscriptions_delete" ON cf_push_subscriptions;
CREATE POLICY "cf_push_subscriptions_delete" ON cf_push_subscriptions
    FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
