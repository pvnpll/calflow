import { createAdminClient } from '@/lib/supabase/server';
import { TABLES } from '@/lib/db-tables';
import { todayStr } from '@/lib/date';
import { getUserTimezone } from '@/lib/services/user-time';
import { getWaterByDate } from '@/lib/services/water.service';
import { getActiveGoals } from '@/lib/services/goals.service';
import { isValidDateStr } from '@/lib/water-validation';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MEAL_REMINDER_SLOTS,
  MEAL_SLOT_CONFIG,
  NotificationValidationError,
  formatMealSlotReminderNotification,
  formatWaterReminderNotification,
  isMealSlotReminderDue,
  isValidHHMM,
  isValidWaterReminderInterval,
  isWaterReminderDue,
  validateNotificationPreferences,
  validatePushSubscription,
} from '@/lib/notification-validation';
import {
  getVapidPublicKey,
  isWebPushConfigured,
  sendWebPushNotification,
  type WebPushPayload,
} from '@/lib/notifications/push';
import type {
  MealReminderSlot,
  NotificationPreferences,
  NotificationPreferencesResponse,
  WaterReminderIntervalMinutes,
} from '@/lib/types';

const MEAL_DB_COLUMNS: Record<
  MealReminderSlot,
  { enabledCol: string; timeCol: string; lastDateCol: string }
> = {
  breakfast: {
    enabledCol: 'breakfast_reminder_enabled',
    timeCol: 'breakfast_reminder_time',
    lastDateCol: 'last_breakfast_reminded_date',
  },
  lunch: {
    enabledCol: 'lunch_reminder_enabled',
    timeCol: 'lunch_reminder_time',
    lastDateCol: 'last_lunch_reminded_date',
  },
  dinner: {
    enabledCol: 'dinner_reminder_enabled',
    timeCol: 'dinner_reminder_time',
    lastDateCol: 'last_dinner_reminded_date',
  },
};

function isMissingTableError(error: any): boolean {
  const code = error?.code;
  const msg = String(error?.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function fromDbPreferences(row: any): NotificationPreferences {
  if (!row) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  return {
    notificationsEnabled: Boolean(row.notifications_enabled),
    waterReminderEnabled: Boolean(row.water_reminder_enabled),
    waterIntervalMinutes: isValidWaterReminderInterval(row.water_interval_minutes)
      ? (row.water_interval_minutes as WaterReminderIntervalMinutes)
      : DEFAULT_NOTIFICATION_PREFERENCES.waterIntervalMinutes,
    quietHoursEnabled:
      typeof row.quiet_hours_enabled === 'boolean'
        ? row.quiet_hours_enabled
        : DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnabled,
    quietHoursStart: isValidHHMM(row.quiet_hours_start)
      ? row.quiet_hours_start
      : DEFAULT_NOTIFICATION_PREFERENCES.quietHoursStart,
    quietHoursEnd: isValidHHMM(row.quiet_hours_end)
      ? row.quiet_hours_end
      : DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnd,
    skipIfGoalMet:
      typeof row.skip_if_goal_met === 'boolean'
        ? row.skip_if_goal_met
        : DEFAULT_NOTIFICATION_PREFERENCES.skipIfGoalMet,
    lastWaterRemindedAt: row.last_water_reminded_at ?? null,
    breakfastReminderEnabled:
      typeof row.breakfast_reminder_enabled === 'boolean'
        ? row.breakfast_reminder_enabled
        : DEFAULT_NOTIFICATION_PREFERENCES.breakfastReminderEnabled,
    breakfastReminderTime: isValidHHMM(row.breakfast_reminder_time)
      ? row.breakfast_reminder_time
      : DEFAULT_NOTIFICATION_PREFERENCES.breakfastReminderTime,
    lastBreakfastRemindedDate:
      typeof row.last_breakfast_reminded_date === 'string'
        ? row.last_breakfast_reminded_date.slice(0, 10)
        : null,
    lunchReminderEnabled:
      typeof row.lunch_reminder_enabled === 'boolean'
        ? row.lunch_reminder_enabled
        : DEFAULT_NOTIFICATION_PREFERENCES.lunchReminderEnabled,
    lunchReminderTime: isValidHHMM(row.lunch_reminder_time)
      ? row.lunch_reminder_time
      : DEFAULT_NOTIFICATION_PREFERENCES.lunchReminderTime,
    lastLunchRemindedDate:
      typeof row.last_lunch_reminded_date === 'string'
        ? row.last_lunch_reminded_date.slice(0, 10)
        : null,
    dinnerReminderEnabled:
      typeof row.dinner_reminder_enabled === 'boolean'
        ? row.dinner_reminder_enabled
        : DEFAULT_NOTIFICATION_PREFERENCES.dinnerReminderEnabled,
    dinnerReminderTime: isValidHHMM(row.dinner_reminder_time)
      ? row.dinner_reminder_time
      : DEFAULT_NOTIFICATION_PREFERENCES.dinnerReminderTime,
    lastDinnerRemindedDate:
      typeof row.last_dinner_reminded_date === 'string'
        ? row.last_dinner_reminded_date.slice(0, 10)
        : null,
  };
}

function toDbPreferences(data: Partial<NotificationPreferences>) {
  const dbData: Record<string, any> = {};
  if (data.notificationsEnabled !== undefined) dbData.notifications_enabled = data.notificationsEnabled;
  if (data.waterReminderEnabled !== undefined) dbData.water_reminder_enabled = data.waterReminderEnabled;
  if (data.waterIntervalMinutes !== undefined) dbData.water_interval_minutes = data.waterIntervalMinutes;
  if (data.quietHoursEnabled !== undefined) dbData.quiet_hours_enabled = data.quietHoursEnabled;
  if (data.quietHoursStart !== undefined) dbData.quiet_hours_start = data.quietHoursStart;
  if (data.quietHoursEnd !== undefined) dbData.quiet_hours_end = data.quietHoursEnd;
  if (data.skipIfGoalMet !== undefined) dbData.skip_if_goal_met = data.skipIfGoalMet;
  if (data.lastWaterRemindedAt !== undefined) dbData.last_water_reminded_at = data.lastWaterRemindedAt;

  for (const slot of MEAL_REMINDER_SLOTS) {
    const { enabledKey, timeKey, lastDateKey } = MEAL_SLOT_CONFIG[slot];
    const { enabledCol, timeCol, lastDateCol } = MEAL_DB_COLUMNS[slot];
    if (data[enabledKey] !== undefined) dbData[enabledCol] = data[enabledKey];
    if (data[timeKey] !== undefined) dbData[timeCol] = data[timeKey];
    if (data[lastDateKey] !== undefined) dbData[lastDateCol] = data[lastDateKey];
  }

  return dbData;
}

export async function getPushSubscriptionCount(userId: string): Promise<{ count: number; migrationPending: boolean }> {
  const supabase = createAdminClient();
  const { count, error } = await supabase
    .from(TABLES.PUSH_SUBSCRIPTIONS)
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  if (error) {
    if (isMissingTableError(error)) {
      return { count: 0, migrationPending: true };
    }
    throw error;
  }

  return { count: count ?? 0, migrationPending: false };
}

export async function getNotificationPreferences(userId: string): Promise<NotificationPreferencesResponse> {
  const supabase = createAdminClient();
  const [prefRes, subMeta] = await Promise.all([
    supabase
      .from(TABLES.NOTIFICATION_PREFERENCES)
      .select('*')
      .eq('user_id', userId)
      .maybeSingle(),
    getPushSubscriptionCount(userId),
  ]);

  let migrationPending = subMeta.migrationPending;
  if (prefRes.error) {
    if (isMissingTableError(prefRes.error)) {
      migrationPending = true;
    } else {
      throw prefRes.error;
    }
  }

  return {
    ...fromDbPreferences(prefRes.data),
    subscriptionCount: subMeta.count,
    webPushConfigured: isWebPushConfigured(),
    vapidPublicKey: getVapidPublicKey(),
    migrationPending,
  };
}

export async function upsertNotificationPreferences(
  userId: string,
  input: unknown,
): Promise<NotificationPreferencesResponse> {
  const validated = validateNotificationPreferences(input);
  const supabase = createAdminClient();

  const dbPayload = toDbPreferences(validated);

  // Anchor the reminder timer when enabling water reminders from off -> on
  // so the first reminder waits the chosen interval rather than firing immediately.
  if (validated.waterReminderEnabled === true) {
    const { data: existing } = await supabase
      .from(TABLES.NOTIFICATION_PREFERENCES)
      .select('water_reminder_enabled')
      .eq('user_id', userId)
      .maybeSingle();

    if (!existing?.water_reminder_enabled) {
      dbPayload.last_water_reminded_at = new Date().toISOString();
    }
  }

  const { error } = await supabase
    .from(TABLES.NOTIFICATION_PREFERENCES)
    .upsert(
      { user_id: userId, ...dbPayload },
      { onConflict: 'user_id' },
    );

  if (error) {
    if (isMissingTableError(error)) {
      throw new NotificationValidationError(
        'Notification tables are not created yet. Please apply supabase/migrations/006_notifications.sql in Supabase.',
      );
    }
    throw error;
  }

  return getNotificationPreferences(userId);
}

export async function upsertPushSubscription(
  userId: string,
  subscriptionInput: unknown,
  userAgent?: string | null,
): Promise<{ subscriptionCount: number }> {
  const subscription = validatePushSubscription(subscriptionInput);
  const supabase = createAdminClient();

  const cleanUa = typeof userAgent === 'string' && userAgent.trim() ? userAgent.trim().slice(0, 500) : null;

  const { error } = await supabase
    .from(TABLES.PUSH_SUBSCRIPTIONS)
    .upsert(
      {
        user_id: userId,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        user_agent: cleanUa,
      },
      { onConflict: 'endpoint' },
    );

  if (error) {
    if (isMissingTableError(error)) {
      throw new NotificationValidationError(
        'Push subscription table is not created yet. Please apply supabase/migrations/006_notifications.sql in Supabase.',
      );
    }
    throw error;
  }

  const { count } = await getPushSubscriptionCount(userId);
  return { subscriptionCount: count };
}

export async function deletePushSubscription(userId: string, endpoint: unknown): Promise<{ subscriptionCount: number }> {
  if (typeof endpoint !== 'string' || !endpoint.trim()) {
    throw new NotificationValidationError('endpoint is required');
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from(TABLES.PUSH_SUBSCRIPTIONS)
    .delete()
    .eq('user_id', userId)
    .eq('endpoint', endpoint.trim());

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  const { count } = await getPushSubscriptionCount(userId);
  return { subscriptionCount: count };
}

export async function acknowledgeWaterReminder(userId: string): Promise<string> {
  const nowIso = new Date().toISOString();
  const supabase = createAdminClient();

  const { error } = await supabase
    .from(TABLES.NOTIFICATION_PREFERENCES)
    .upsert(
      { user_id: userId, last_water_reminded_at: nowIso },
      { onConflict: 'user_id' },
    );

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  return nowIso;
}

export async function acknowledgeMealReminder(
  userId: string,
  slot: MealReminderSlot,
  localDate?: string,
): Promise<string> {
  const targetDate =
    typeof localDate === 'string' && isValidDateStr(localDate)
      ? localDate
      : todayStr(await getUserTimezone(userId));
  const supabase = createAdminClient();
  const { lastDateCol } = MEAL_DB_COLUMNS[slot];

  const { error } = await supabase
    .from(TABLES.NOTIFICATION_PREFERENCES)
    .upsert(
      { user_id: userId, [lastDateCol]: targetDate },
      { onConflict: 'user_id' },
    );

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  return targetDate;
}

export async function sendPushToUser(
  userId: string,
  payload: WebPushPayload,
): Promise<{ sent: number; total: number; removedStale: number; webPushConfigured: boolean }> {
  const webPushConfigured = isWebPushConfigured();
  const supabase = createAdminClient();
  const { data: subs, error } = await supabase
    .from(TABLES.PUSH_SUBSCRIPTIONS)
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);

  if (error) {
    if (isMissingTableError(error)) {
      return { sent: 0, total: 0, removedStale: 0, webPushConfigured };
    }
    throw error;
  }

  if (!subs?.length || !webPushConfigured) {
    return { sent: 0, total: subs?.length ?? 0, removedStale: 0, webPushConfigured };
  }

  let sent = 0;
  let removedStale = 0;

  await Promise.all(
    subs.map(async (sub) => {
      const result = await sendWebPushNotification(sub, payload);
      if (result.ok) {
        sent += 1;
      } else if (result.gone) {
        removedStale += 1;
        await supabase
          .from(TABLES.PUSH_SUBSCRIPTIONS)
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', sub.endpoint);
      }
    }),
  );

  return { sent, total: subs.length, removedStale, webPushConfigured };
}

async function getLatestWaterLogCreatedAt(userId: string, dateStr: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(TABLES.WATER_LOGS)
    .select('created_at')
    .eq('user_id', userId)
    .eq('date', dateStr)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return null;
  return data?.created_at ?? null;
}

/**
 * Evaluates all users who enabled water reminders and dispatches Web Push notifications to due devices.
 * Atomic conditional update on `last_water_reminded_at` prevents double-sends across overlapping runs.
 */
export async function dispatchDueWaterReminders(): Promise<{
  checked: number;
  sent: number;
  skippedQuietHours: number;
  skippedGoalMet: number;
  skippedNotDue: number;
  skippedNoSubscription: number;
  removedStale: number;
  failed: number;
  webPushConfigured: boolean;
}> {
  const webPushConfigured = isWebPushConfigured();
  const summary = {
    checked: 0,
    sent: 0,
    skippedQuietHours: 0,
    skippedGoalMet: 0,
    skippedNotDue: 0,
    skippedNoSubscription: 0,
    removedStale: 0,
    failed: 0,
    webPushConfigured,
  };

  if (!webPushConfigured) {
    return summary;
  }

  const supabase = createAdminClient();
  const { data: rows, error } = await supabase
    .from(TABLES.NOTIFICATION_PREFERENCES)
    .select('*')
    .eq('notifications_enabled', true)
    .eq('water_reminder_enabled', true);

  if (error) {
    if (isMissingTableError(error)) return summary;
    throw error;
  }

  if (!rows?.length) return summary;

  const now = new Date();
  const CRON_GRACE_MS = 5 * 60_000;

  for (const row of rows) {
    summary.checked += 1;
    const userId = row.user_id as string;
    const prefs = fromDbPreferences(row);

    try {
      const subMeta = await getPushSubscriptionCount(userId);
      if (subMeta.count === 0) {
        summary.skippedNoSubscription += 1;
        continue;
      }

      const timeZone = await getUserTimezone(userId);
      const localToday = todayStr(timeZone);
      const [waterConsumedMl, goals, latestWaterLogAt] = await Promise.all([
        getWaterByDate(userId, localToday),
        getActiveGoals(userId),
        getLatestWaterLogCreatedAt(userId, localToday),
      ]);
      const waterTargetMl = Number(goals?.water_target_ml) || 2500;

      const evalResult = isWaterReminderDue({
        prefs,
        now,
        timeZone,
        waterConsumedMl,
        waterTargetMl,
        latestWaterLogAt,
        graceMs: CRON_GRACE_MS,
      });

      if (!evalResult.due) {
        if (evalResult.reason === 'quiet_hours') summary.skippedQuietHours += 1;
        else if (evalResult.reason === 'goal_met') summary.skippedGoalMet += 1;
        else summary.skippedNotDue += 1;
        continue;
      }

      // Claim the notification window atomically so overlapping invocations cannot double-send.
      const claimTimestamp = now.toISOString();
      const cutoffIso = new Date(
        now.getTime() - prefs.waterIntervalMinutes * 60_000 + CRON_GRACE_MS,
      ).toISOString();

      let claimQuery = supabase
        .from(TABLES.NOTIFICATION_PREFERENCES)
        .update({ last_water_reminded_at: claimTimestamp })
        .eq('user_id', userId)
        .eq('notifications_enabled', true)
        .eq('water_reminder_enabled', true);

      if (prefs.lastWaterRemindedAt) {
        claimQuery = claimQuery.lte('last_water_reminded_at', cutoffIso);
      } else {
        claimQuery = claimQuery.is('last_water_reminded_at', null);
      }

      const { data: claimed } = await claimQuery.select('user_id').maybeSingle();
      if (!claimed) {
        summary.skippedNotDue += 1;
        continue;
      }

      const payload = formatWaterReminderNotification({
        consumedMl: waterConsumedMl,
        targetMl: waterTargetMl,
      });

      const pushRes = await sendPushToUser(userId, payload);
      summary.removedStale += pushRes.removedStale;
      if (pushRes.sent > 0) {
        summary.sent += 1;
      }
    } catch (err) {
      console.error('[Water reminder dispatch error]', userId, err);
      summary.failed += 1;
    }
  }

  return summary;
}

async function getLoggedMealTypesForDate(userId: string, dateStr: string): Promise<string[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(TABLES.MEALS)
    .select('meal_type')
    .eq('user_id', userId)
    .eq('date', dateStr);

  if (error) throw error;
  return (data || [])
    .map((row: { meal_type?: string | null }) => row.meal_type)
    .filter((v): v is string => typeof v === 'string' && v.length > 0);
}

/**
 * Evaluates all users with Breakfast, Lunch, or Dinner reminders enabled and sends
 * Web Push once per local calendar day for any slot not yet logged in cf_meals.
 */
export async function dispatchDueMealReminders(): Promise<{
  checked: number;
  sent: number;
  bySlot: Record<MealReminderSlot, number>;
  skippedMealLogged: number;
  skippedNotDue: number;
  skippedNoSubscription: number;
  removedStale: number;
  failed: number;
  webPushConfigured: boolean;
}> {
  const webPushConfigured = isWebPushConfigured();
  const summary = {
    checked: 0,
    sent: 0,
    bySlot: { breakfast: 0, lunch: 0, dinner: 0 },
    skippedMealLogged: 0,
    skippedNotDue: 0,
    skippedNoSubscription: 0,
    removedStale: 0,
    failed: 0,
    webPushConfigured,
  };

  if (!webPushConfigured) {
    return summary;
  }

  const supabase = createAdminClient();
  const { data: rows, error } = await supabase
    .from(TABLES.NOTIFICATION_PREFERENCES)
    .select('*')
    .eq('notifications_enabled', true)
    .or('breakfast_reminder_enabled.eq.true,lunch_reminder_enabled.eq.true,dinner_reminder_enabled.eq.true');

  if (error) {
    if (isMissingTableError(error)) return summary;
    throw error;
  }

  if (!rows?.length) return summary;

  const now = new Date();
  const CRON_GRACE_MS = 5 * 60_000;

  for (const row of rows) {
    summary.checked += 1;
    const userId = row.user_id as string;
    const prefs = fromDbPreferences(row);

    try {
      const subMeta = await getPushSubscriptionCount(userId);
      if (subMeta.count === 0) {
        summary.skippedNoSubscription += 1;
        continue;
      }

      const timeZone = await getUserTimezone(userId);
      const localToday = todayStr(timeZone);

      const candidateSlots = MEAL_REMINDER_SLOTS.filter(
        (slot) =>
          isMealSlotReminderDue({
            slot,
            prefs,
            now,
            timeZone,
            localDate: localToday,
            loggedMealTypes: [],
            graceMs: CRON_GRACE_MS,
          }).due,
      );

      if (candidateSlots.length === 0) {
        summary.skippedNotDue += 1;
        continue;
      }

      const loggedMealTypes = await getLoggedMealTypesForDate(userId, localToday);

      for (const slot of candidateSlots) {
        const evalResult = isMealSlotReminderDue({
          slot,
          prefs,
          now,
          timeZone,
          localDate: localToday,
          loggedMealTypes,
          graceMs: CRON_GRACE_MS,
        });

        if (!evalResult.due) {
          if (evalResult.reason === 'meal_logged') summary.skippedMealLogged += 1;
          else summary.skippedNotDue += 1;
          continue;
        }

        const { enabledCol, lastDateCol } = MEAL_DB_COLUMNS[slot];
        const { lastDateKey } = MEAL_SLOT_CONFIG[slot];

        // Claim today's slot reminder atomically so overlapping crons cannot double-send.
        let claimQuery = supabase
          .from(TABLES.NOTIFICATION_PREFERENCES)
          .update({ [lastDateCol]: localToday })
          .eq('user_id', userId)
          .eq('notifications_enabled', true)
          .eq(enabledCol, true);

        if (prefs[lastDateKey]) {
          claimQuery = claimQuery.neq(lastDateCol, localToday);
        } else {
          claimQuery = claimQuery.is(lastDateCol, null);
        }

        const { data: claimed } = await claimQuery.select('user_id').maybeSingle();
        if (!claimed) {
          summary.skippedNotDue += 1;
          continue;
        }

        const pushRes = await sendPushToUser(
          userId,
          formatMealSlotReminderNotification(slot, localToday),
        );
        summary.removedStale += pushRes.removedStale;
        if (pushRes.sent > 0) {
          summary.sent += 1;
          summary.bySlot[slot] += 1;
        }
      }
    } catch (err) {
      console.error('[Meal reminder dispatch error]', userId, err);
      summary.failed += 1;
    }
  }

  return summary;
}
