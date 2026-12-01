export type WaterReminderIntervalMinutes = 30 | 60 | 90 | 120 | 180 | 240;

export interface NotificationPreferences {
  notificationsEnabled: boolean;
  waterReminderEnabled: boolean;
  waterIntervalMinutes: WaterReminderIntervalMinutes;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  skipIfGoalMet: boolean;
  lastWaterRemindedAt: string | null;
  mealReminderEnabled: boolean;
  mealReminderTime: string;
  lastMealRemindedDate: string | null;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export const WATER_REMINDER_INTERVALS: readonly WaterReminderIntervalMinutes[] = [
  30,
  60,
  90,
  120,
  180,
  240,
] as const;

export const WATER_REMINDER_INTERVAL_LABELS: Record<WaterReminderIntervalMinutes, string> = {
  30: 'Every 30 minutes',
  60: 'Every 1 hour',
  90: 'Every 1.5 hours',
  120: 'Every 2 hours',
  180: 'Every 3 hours',
  240: 'Every 4 hours',
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  notificationsEnabled: false,
  waterReminderEnabled: false,
  waterIntervalMinutes: 60,
  quietHoursEnabled: true,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  skipIfGoalMet: true,
  lastWaterRemindedAt: null,
  mealReminderEnabled: true,
  mealReminderTime: '22:00',
  lastMealRemindedDate: null,
};

const HHMM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export class NotificationValidationError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = 'NotificationValidationError';
  }
}

export function isValidHHMM(value: unknown): value is string {
  return typeof value === 'string' && HHMM_RE.test(value);
}

export function isValidWaterReminderInterval(value: unknown): value is WaterReminderIntervalMinutes {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (WATER_REMINDER_INTERVALS as readonly number[]).includes(value)
  );
}

function assertBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new NotificationValidationError(`${field} must be a boolean`);
  }
  return value;
}

export type NotificationPreferencesUpdate = Partial<
  Omit<NotificationPreferences, 'lastWaterRemindedAt' | 'lastMealRemindedDate'>
>;

export function validateNotificationPreferences(
  input: unknown,
): NotificationPreferencesUpdate {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new NotificationValidationError('Preferences payload must be a JSON object');
  }

  const raw = input as Record<string, unknown>;
  const out: NotificationPreferencesUpdate = {};

  if (raw.notificationsEnabled !== undefined) {
    out.notificationsEnabled = assertBoolean(raw.notificationsEnabled, 'notificationsEnabled');
  }
  if (raw.waterReminderEnabled !== undefined) {
    out.waterReminderEnabled = assertBoolean(raw.waterReminderEnabled, 'waterReminderEnabled');
  }
  if (raw.waterIntervalMinutes !== undefined) {
    const num =
      typeof raw.waterIntervalMinutes === 'string' && raw.waterIntervalMinutes.trim() !== ''
        ? Number(raw.waterIntervalMinutes)
        : raw.waterIntervalMinutes;
    if (!isValidWaterReminderInterval(num)) {
      throw new NotificationValidationError(
        `waterIntervalMinutes must be one of ${WATER_REMINDER_INTERVALS.join(', ')}`,
      );
    }
    out.waterIntervalMinutes = num;
  }
  if (raw.quietHoursEnabled !== undefined) {
    out.quietHoursEnabled = assertBoolean(raw.quietHoursEnabled, 'quietHoursEnabled');
  }
  if (raw.quietHoursStart !== undefined) {
    if (!isValidHHMM(raw.quietHoursStart)) {
      throw new NotificationValidationError('quietHoursStart must be a valid 24-hour HH:MM string');
    }
    out.quietHoursStart = raw.quietHoursStart;
  }
  if (raw.quietHoursEnd !== undefined) {
    if (!isValidHHMM(raw.quietHoursEnd)) {
      throw new NotificationValidationError('quietHoursEnd must be a valid 24-hour HH:MM string');
    }
    out.quietHoursEnd = raw.quietHoursEnd;
  }
  if (raw.skipIfGoalMet !== undefined) {
    out.skipIfGoalMet = assertBoolean(raw.skipIfGoalMet, 'skipIfGoalMet');
  }
  if (raw.mealReminderEnabled !== undefined) {
    out.mealReminderEnabled = assertBoolean(raw.mealReminderEnabled, 'mealReminderEnabled');
  }
  if (raw.mealReminderTime !== undefined) {
    if (!isValidHHMM(raw.mealReminderTime)) {
      throw new NotificationValidationError('mealReminderTime must be a valid 24-hour HH:MM string');
    }
    out.mealReminderTime = raw.mealReminderTime;
  }

  if (Object.keys(out).length === 0) {
    throw new NotificationValidationError('No valid notification preference fields were provided');
  }

  return out;
}

export function validatePushSubscription(input: unknown): PushSubscriptionInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new NotificationValidationError('Push subscription payload must be a JSON object');
  }

  const raw = input as Record<string, unknown>;
  if (typeof raw.endpoint !== 'string' || raw.endpoint.trim().length === 0 || raw.endpoint.length > 2048) {
    throw new NotificationValidationError('Invalid push subscription endpoint');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw.endpoint);
  } catch {
    throw new NotificationValidationError('Push subscription endpoint must be a valid URL');
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new NotificationValidationError('Push subscription endpoint must use HTTPS');
  }

  const keys = raw.keys as Record<string, unknown> | undefined;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) {
    throw new NotificationValidationError('Push subscription keys are required');
  }

  if (typeof keys.p256dh !== 'string' || keys.p256dh.trim().length < 16 || keys.p256dh.length > 512) {
    throw new NotificationValidationError('Invalid push subscription p256dh key');
  }
  if (typeof keys.auth !== 'string' || keys.auth.trim().length < 8 || keys.auth.length > 512) {
    throw new NotificationValidationError('Invalid push subscription auth secret');
  }

  return {
    endpoint: raw.endpoint.trim(),
    keys: {
      p256dh: keys.p256dh.trim(),
      auth: keys.auth.trim(),
    },
  };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function resolveSafeTimeZone(tz: unknown): string {
  if (typeof tz !== 'string' || !tz.trim()) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

function getLocalMinutesOfDay(now: Date, timeZone?: string): number {
  const tz = resolveSafeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hourPart = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minutePart = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hourPart * 60 + minutePart;
}

/**
 * Checks if `now` in `timeZone` falls within `[startHHMM, endHHMM)`.
 * Handles overnight intervals such as 22:00 -> 08:00. Equal start and end returns false.
 */
export function isWithinQuietHours(
  now: Date,
  timeZone: string | undefined,
  startHHMM: string,
  endHHMM: string,
): boolean {
  if (!isValidHHMM(startHHMM) || !isValidHHMM(endHHMM)) return false;
  const start = parseMinutes(startHHMM);
  const end = parseMinutes(endHHMM);
  if (start === end) return false;

  const current = getLocalMinutesOfDay(now, timeZone);
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

export interface WaterReminderEvaluation {
  due: boolean;
  reason: 'disabled' | 'quiet_hours' | 'goal_met' | 'interval_not_elapsed' | 'due';
  nextCheckAfterMs: number;
}

/**
 * Pure scheduler evaluation used by both the server cron dispatcher and client scheduler.
 */
export function isWaterReminderDue({
  prefs,
  now = new Date(),
  timeZone,
  waterConsumedMl,
  waterTargetMl,
  latestWaterLogAt,
  graceMs = 0,
}: {
  prefs: Pick<
    NotificationPreferences,
    | 'notificationsEnabled'
    | 'waterReminderEnabled'
    | 'waterIntervalMinutes'
    | 'quietHoursEnabled'
    | 'quietHoursStart'
    | 'quietHoursEnd'
    | 'skipIfGoalMet'
    | 'lastWaterRemindedAt'
  >;
  now?: Date;
  timeZone?: string;
  waterConsumedMl: number;
  waterTargetMl: number;
  latestWaterLogAt?: string | null;
  graceMs?: number;
}): WaterReminderEvaluation {
  const intervalMs = prefs.waterIntervalMinutes * 60_000;

  if (!prefs.notificationsEnabled || !prefs.waterReminderEnabled) {
    return { due: false, reason: 'disabled', nextCheckAfterMs: intervalMs };
  }

  if (prefs.quietHoursEnabled && isWithinQuietHours(now, timeZone, prefs.quietHoursStart, prefs.quietHoursEnd)) {
    return { due: false, reason: 'quiet_hours', nextCheckAfterMs: 15 * 60_000 };
  }

  if (prefs.skipIfGoalMet && waterTargetMl > 0 && waterConsumedMl >= waterTargetMl) {
    return { due: false, reason: 'goal_met', nextCheckAfterMs: 30 * 60_000 };
  }

  const nowMs = now.getTime();
  const lastRemindedMs = prefs.lastWaterRemindedAt ? Date.parse(prefs.lastWaterRemindedAt) : NaN;
  const lastLogMs = latestWaterLogAt ? Date.parse(latestWaterLogAt) : NaN;

  const timestamps = [lastRemindedMs, lastLogMs].filter((t) => Number.isFinite(t));
  if (timestamps.length === 0) {
    return { due: true, reason: 'due', nextCheckAfterMs: intervalMs };
  }

  const latestActivityMs = Math.max(...timestamps);
  const elapsedMs = nowMs - latestActivityMs;
  const effectiveThresholdMs = Math.max(60_000, intervalMs - Math.max(0, graceMs));

  if (elapsedMs >= effectiveThresholdMs) {
    return { due: true, reason: 'due', nextCheckAfterMs: intervalMs };
  }

  return {
    due: false,
    reason: 'interval_not_elapsed',
    nextCheckAfterMs: Math.max(15_000, intervalMs - Math.max(0, elapsedMs)),
  };
}

export function formatWaterReminderNotification({
  consumedMl,
  targetMl,
}: {
  consumedMl: number;
  targetMl: number;
}): { title: string; body: string; tag: string; url: string } {
  const safeTarget = targetMl > 0 ? targetMl : 2500;
  const safeConsumed = Math.max(0, consumedMl);
  const consumedL = (safeConsumed / 1000).toFixed(2).replace(/\.?0+$/, '');
  const targetL = (safeTarget / 1000).toFixed(2).replace(/\.?0+$/, '');
  const remainingMl = Math.max(0, Math.round(safeTarget - safeConsumed));

  const body =
    safeConsumed > 0 && remainingMl > 0
      ? `You're at ${consumedL}L of ${targetL}L today (${remainingMl} ml left). Have a glass of water.`
      : `Stay hydrated — log a glass of water toward your ${targetL}L daily goal.`;

  return {
    title: 'Time to drink water',
    body,
    tag: 'calflow-water-reminder',
    url: '/dashboard',
  };
}

export interface MealReminderEvaluation {
  due: boolean;
  reason: 'disabled' | 'already_reminded_today' | 'meals_logged' | 'before_time' | 'due';
}

/**
 * Pure daily end-of-day meal reminder evaluation shared by cron dispatch and in-app scheduler.
 */
export function isMealReminderDue({
  prefs,
  now = new Date(),
  timeZone,
  localDate,
  mealsLoggedCount,
  graceMs = 0,
}: {
  prefs: Pick<
    NotificationPreferences,
    'notificationsEnabled' | 'mealReminderEnabled' | 'mealReminderTime' | 'lastMealRemindedDate'
  >;
  now?: Date;
  timeZone?: string;
  localDate: string;
  mealsLoggedCount: number;
  graceMs?: number;
}): MealReminderEvaluation {
  if (!prefs.notificationsEnabled || !prefs.mealReminderEnabled) {
    return { due: false, reason: 'disabled' };
  }

  if (prefs.lastMealRemindedDate === localDate) {
    return { due: false, reason: 'already_reminded_today' };
  }

  if (mealsLoggedCount > 0) {
    return { due: false, reason: 'meals_logged' };
  }

  const reminderTime = isValidHHMM(prefs.mealReminderTime)
    ? prefs.mealReminderTime
    : DEFAULT_NOTIFICATION_PREFERENCES.mealReminderTime;
  const targetMinutes = parseMinutes(reminderTime);
  const graceMinutes = Math.floor(Math.max(0, graceMs) / 60_000);
  const effectiveTargetMinutes = Math.max(0, targetMinutes - graceMinutes);
  const currentMinutes = getLocalMinutesOfDay(now, timeZone);

  if (currentMinutes < effectiveTargetMinutes) {
    return { due: false, reason: 'before_time' };
  }

  return { due: true, reason: 'due' };
}

export function formatMealReminderNotification(): {
  title: string;
  body: string;
  tag: string;
  url: string;
  actions: Array<{ action: string; title: string }>;
} {
  return {
    title: "Don't forget today's meals",
    body: "You haven't logged any meals for today yet. Take a minute to add them in CalFlow.",
    tag: 'calflow-meal-reminder',
    url: '/meals',
    actions: [
      { action: 'open-meals', title: 'Add meals' },
      { action: 'open-app', title: 'Open CalFlow' },
    ],
  };
}
