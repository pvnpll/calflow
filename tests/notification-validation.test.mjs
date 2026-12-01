import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MEAL_REMINDER_SLOTS,
  NotificationValidationError,
  WATER_REMINDER_INTERVALS,
  formatMealSlotReminderNotification,
  formatWaterReminderNotification,
  isMealSlotReminderDue,
  isWithinQuietHours,
  isWaterReminderDue,
  validateNotificationPreferences,
  validatePushSubscription,
} from '../src/lib/notification-validation.ts';

describe('Notification Validation: Preferences', () => {
  it('rejects non-object and empty payloads with NotificationValidationError', () => {
    assert.throws(() => validateNotificationPreferences(null), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences(undefined), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences('invalid'), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences([]), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({}), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ unknownField: true }), NotificationValidationError);
  });

  it('rejects non-boolean values for boolean flags', () => {
    assert.throws(
      () => validateNotificationPreferences({ notificationsEnabled: 'true' }),
      NotificationValidationError,
    );
    assert.throws(
      () => validateNotificationPreferences({ waterReminderEnabled: 1 }),
      NotificationValidationError,
    );
    assert.throws(
      () => validateNotificationPreferences({ quietHoursEnabled: null }),
      NotificationValidationError,
    );
    assert.throws(
      () => validateNotificationPreferences({ skipIfGoalMet: 0 }),
      NotificationValidationError,
    );
  });

  it('validates waterIntervalMinutes against allowed discrete intervals', () => {
    for (const interval of WATER_REMINDER_INTERVALS) {
      assert.deepStrictEqual(validateNotificationPreferences({ waterIntervalMinutes: interval }), {
        waterIntervalMinutes: interval,
      });
    }

    assert.deepStrictEqual(validateNotificationPreferences({ waterIntervalMinutes: '90' }), {
      waterIntervalMinutes: 90,
    });

    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: 0 }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: 15 }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: 45 }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: 60.5 }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: '' }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ waterIntervalMinutes: 'abc' }), NotificationValidationError);
  });

  it('validates quietHoursStart and quietHoursEnd as 24-hour HH:MM strings', () => {
    assert.deepStrictEqual(
      validateNotificationPreferences({ quietHoursStart: '00:00', quietHoursEnd: '23:59' }),
      { quietHoursStart: '00:00', quietHoursEnd: '23:59' },
    );

    assert.throws(() => validateNotificationPreferences({ quietHoursStart: '24:00' }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ quietHoursStart: '8:00' }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ quietHoursEnd: '12:60' }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ quietHoursEnd: '22:00:00' }), NotificationValidationError);
    assert.throws(() => validateNotificationPreferences({ quietHoursStart: 2200 }), NotificationValidationError);
  });

  it('accepts full and partial valid preference updates', () => {
    const validated = validateNotificationPreferences({
      notificationsEnabled: true,
      waterReminderEnabled: true,
      waterIntervalMinutes: 120,
      quietHoursEnabled: false,
      quietHoursStart: '21:30',
      quietHoursEnd: '07:15',
      skipIfGoalMet: false,
    });

    assert.deepStrictEqual(validated, {
      notificationsEnabled: true,
      waterReminderEnabled: true,
      waterIntervalMinutes: 120,
      quietHoursEnabled: false,
      quietHoursStart: '21:30',
      quietHoursEnd: '07:15',
      skipIfGoalMet: false,
    });
  });
});

describe('Notification Validation: Push Subscription', () => {
  const validSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test-subscription-token',
    keys: {
      p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
      auth: 'tBHItJI5svbpez7KI4CCXg',
    },
  };

  it('accepts a valid HTTPS push subscription and trims fields', () => {
    const result = validatePushSubscription({
      endpoint: `  ${validSubscription.endpoint}  `,
      keys: {
        p256dh: ` ${validSubscription.keys.p256dh} `,
        auth: ` ${validSubscription.keys.auth} `,
      },
    });

    assert.deepStrictEqual(result, validSubscription);
  });

  it('rejects non-object payloads and invalid or non-HTTPS endpoints', () => {
    assert.throws(() => validatePushSubscription(null), NotificationValidationError);
    assert.throws(() => validatePushSubscription([]), NotificationValidationError);
    assert.throws(() => validatePushSubscription({ ...validSubscription, endpoint: '' }), NotificationValidationError);
    assert.throws(
      () => validatePushSubscription({ ...validSubscription, endpoint: 'not-a-url' }),
      NotificationValidationError,
    );
    assert.throws(
      () =>
        validatePushSubscription({
          ...validSubscription,
          endpoint: 'http://push.example.com/sub/123',
        }),
      NotificationValidationError,
    );
    assert.throws(
      () =>
        validatePushSubscription({
          ...validSubscription,
          endpoint: `https://push.example.com/${'a'.repeat(2050)}`,
        }),
      NotificationValidationError,
    );
  });

  it('rejects missing or malformed p256dh/auth keys', () => {
    assert.throws(() => validatePushSubscription({ endpoint: validSubscription.endpoint }), NotificationValidationError);
    assert.throws(
      () => validatePushSubscription({ endpoint: validSubscription.endpoint, keys: [] }),
      NotificationValidationError,
    );
    assert.throws(
      () =>
        validatePushSubscription({
          endpoint: validSubscription.endpoint,
          keys: { ...validSubscription.keys, p256dh: 'short-key' },
        }),
      NotificationValidationError,
    );
    assert.throws(
      () =>
        validatePushSubscription({
          endpoint: validSubscription.endpoint,
          keys: { ...validSubscription.keys, auth: 'short' },
        }),
      NotificationValidationError,
    );
  });
});

describe('Quiet Hours Evaluation', () => {
  it('handles overnight quiet hours (22:00-08:00) with half-open boundaries', () => {
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T21:59:00.000Z'), 'UTC', '22:00', '08:00'), false);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T22:00:00.000Z'), 'UTC', '22:00', '08:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-11T00:00:00.000Z'), 'UTC', '22:00', '08:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-11T07:59:00.000Z'), 'UTC', '22:00', '08:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-11T08:00:00.000Z'), 'UTC', '22:00', '08:00'), false);
  });

  it('handles daytime quiet hours (09:00-17:00)', () => {
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T08:59:00.000Z'), 'UTC', '09:00', '17:00'), false);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T09:00:00.000Z'), 'UTC', '09:00', '17:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T13:15:00.000Z'), 'UTC', '09:00', '17:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T16:59:00.000Z'), 'UTC', '09:00', '17:00'), true);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T17:00:00.000Z'), 'UTC', '09:00', '17:00'), false);
  });

  it('returns false when start and end are equal or invalid', () => {
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T22:00:00.000Z'), 'UTC', '22:00', '22:00'), false);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T12:00:00.000Z'), 'UTC', '00:00', '00:00'), false);
    assert.strictEqual(isWithinQuietHours(new Date('2026-11-10T12:00:00.000Z'), 'UTC', 'invalid', '08:00'), false);
  });

  it('evaluates Asia/Kolkata (+05:30) vs UTC timezone boundaries accurately', () => {
    // 16:30 UTC is 22:00 IST (exact start of 22:00-08:00 quiet hours in Asia/Kolkata)
    const istStart = new Date('2026-11-10T16:30:00.000Z');
    assert.strictEqual(isWithinQuietHours(istStart, 'UTC', '22:00', '08:00'), false);
    assert.strictEqual(isWithinQuietHours(istStart, 'Asia/Kolkata', '22:00', '08:00'), true);

    // 02:30 UTC is 08:00 IST (exact exclusive end in Asia/Kolkata, still quiet in UTC)
    const istEnd = new Date('2026-11-11T02:30:00.000Z');
    assert.strictEqual(isWithinQuietHours(istEnd, 'UTC', '22:00', '08:00'), true);
    assert.strictEqual(isWithinQuietHours(istEnd, 'Asia/Kolkata', '22:00', '08:00'), false);

    // Invalid timezone safely falls back to UTC
    assert.strictEqual(isWithinQuietHours(istEnd, 'Invalid/Zone', '22:00', '08:00'), true);
  });
});

describe('Water Reminder Due Evaluation', () => {
  const basePrefs = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    notificationsEnabled: true,
    waterReminderEnabled: true,
    waterIntervalMinutes: 60,
    quietHoursEnabled: true,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    skipIfGoalMet: true,
    lastWaterRemindedAt: null,
  };

  it('returns disabled when master notifications or water reminder is off', () => {
    const res1 = isWaterReminderDue({
      prefs: { ...basePrefs, notificationsEnabled: false },
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 0,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(res1, { due: false, reason: 'disabled', nextCheckAfterMs: 60 * 60_000 });

    const res2 = isWaterReminderDue({
      prefs: { ...basePrefs, waterReminderEnabled: false },
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 0,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(res2, { due: false, reason: 'disabled', nextCheckAfterMs: 60 * 60_000 });
  });

  it('returns quiet_hours during configured quiet window', () => {
    const res = isWaterReminderDue({
      prefs: basePrefs,
      now: new Date('2026-11-10T23:15:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 500,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(res, { due: false, reason: 'quiet_hours', nextCheckAfterMs: 15 * 60_000 });
  });

  it('returns goal_met when skipIfGoalMet is true and daily target is reached', () => {
    const res = isWaterReminderDue({
      prefs: basePrefs,
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 2500,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(res, { due: false, reason: 'goal_met', nextCheckAfterMs: 30 * 60_000 });

    const whenDisabledSkip = isWaterReminderDue({
      prefs: { ...basePrefs, skipIfGoalMet: false },
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 3000,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(whenDisabledSkip, { due: true, reason: 'due', nextCheckAfterMs: 60 * 60_000 });
  });

  it('returns interval_not_elapsed when lastWaterRemindedAt is within interval', () => {
    const now = new Date('2026-11-10T12:30:00.000Z');
    const res = isWaterReminderDue({
      prefs: {
        ...basePrefs,
        lastWaterRemindedAt: '2026-11-10T12:00:00.000Z',
      },
      now,
      timeZone: 'UTC',
      waterConsumedMl: 750,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(res, {
      due: false,
      reason: 'interval_not_elapsed',
      nextCheckAfterMs: 30 * 60_000,
    });
  });

  it('delays next reminder when latestWaterLogAt is more recent than lastWaterRemindedAt', () => {
    const now = new Date('2026-11-10T13:00:00.000Z');
    const res = isWaterReminderDue({
      prefs: {
        ...basePrefs,
        lastWaterRemindedAt: '2026-11-10T11:30:00.000Z',
      },
      now,
      timeZone: 'UTC',
      waterConsumedMl: 1000,
      waterTargetMl: 2500,
      latestWaterLogAt: '2026-11-10T12:40:00.000Z',
    });
    assert.deepStrictEqual(res, {
      due: false,
      reason: 'interval_not_elapsed',
      nextCheckAfterMs: 40 * 60_000,
    });
  });

  it('returns due once interval has elapsed or no prior activity exists', () => {
    const firstEver = isWaterReminderDue({
      prefs: basePrefs,
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 0,
      waterTargetMl: 2500,
    });
    assert.deepStrictEqual(firstEver, { due: true, reason: 'due', nextCheckAfterMs: 60 * 60_000 });

    const elapsed = isWaterReminderDue({
      prefs: {
        ...basePrefs,
        lastWaterRemindedAt: '2026-11-10T11:00:00.000Z',
      },
      now: new Date('2026-11-10T12:00:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 500,
      waterTargetMl: 2500,
      latestWaterLogAt: '2026-11-10T10:30:00.000Z',
    });
    assert.deepStrictEqual(elapsed, { due: true, reason: 'due', nextCheckAfterMs: 60 * 60_000 });
  });

  it('supports graceMs tolerance for cron scheduling windows', () => {
    const now = new Date('2026-11-10T12:55:00.000Z');
    const lastRemindedAt = '2026-11-10T12:00:00.000Z';

    const withinGrace = isWaterReminderDue({
      prefs: { ...basePrefs, lastWaterRemindedAt: lastRemindedAt },
      now,
      timeZone: 'UTC',
      waterConsumedMl: 500,
      waterTargetMl: 2500,
      graceMs: 5 * 60_000,
    });
    assert.deepStrictEqual(withinGrace, { due: true, reason: 'due', nextCheckAfterMs: 60 * 60_000 });

    const beforeGrace = isWaterReminderDue({
      prefs: { ...basePrefs, lastWaterRemindedAt: lastRemindedAt },
      now: new Date('2026-11-10T12:54:00.000Z'),
      timeZone: 'UTC',
      waterConsumedMl: 500,
      waterTargetMl: 2500,
      graceMs: 5 * 60_000,
    });
    assert.deepStrictEqual(beforeGrace, {
      due: false,
      reason: 'interval_not_elapsed',
      nextCheckAfterMs: 6 * 60_000,
    });
  });
});

describe('Water Reminder Notification Formatting', () => {
  it('formats remaining water progress when intake is in progress', () => {
    assert.deepStrictEqual(formatWaterReminderNotification({ consumedMl: 1250, targetMl: 2500 }), {
      title: 'Time to drink water',
      body: "You're at 1.25L of 2.5L today (1250 ml left). Have a glass of water.",
      tag: 'calflow-water-reminder',
      url: '/dashboard',
    });

    assert.deepStrictEqual(formatWaterReminderNotification({ consumedMl: 1000, targetMl: 2000 }), {
      title: 'Time to drink water',
      body: "You're at 1L of 2L today (1000 ml left). Have a glass of water.",
      tag: 'calflow-water-reminder',
      url: '/dashboard',
    });
  });

  it('formats fallback prompt when consumed is zero, goal is met, or target is invalid', () => {
    assert.deepStrictEqual(formatWaterReminderNotification({ consumedMl: 0, targetMl: 2500 }), {
      title: 'Time to drink water',
      body: 'Stay hydrated — log a glass of water toward your 2.5L daily goal.',
      tag: 'calflow-water-reminder',
      url: '/dashboard',
    });

    assert.deepStrictEqual(formatWaterReminderNotification({ consumedMl: 2500, targetMl: 2500 }), {
      title: 'Time to drink water',
      body: 'Stay hydrated — log a glass of water toward your 2.5L daily goal.',
      tag: 'calflow-water-reminder',
      url: '/dashboard',
    });

    assert.deepStrictEqual(formatWaterReminderNotification({ consumedMl: -50, targetMl: 0 }), {
      title: 'Time to drink water',
      body: 'Stay hydrated — log a glass of water toward your 2.5L daily goal.',
      tag: 'calflow-water-reminder',
      url: '/dashboard',
    });
  });
});

describe('Meal Slot Reminder Preferences & Scheduling', () => {
  const basePrefs = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    notificationsEnabled: true,
  };

  it('defaults breakfast (10:00), lunch (15:00), and dinner (22:00) reminders to enabled', () => {
    assert.deepStrictEqual(MEAL_REMINDER_SLOTS, ['breakfast', 'lunch', 'dinner']);
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.breakfastReminderEnabled, true);
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.breakfastReminderTime, '10:00');
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.lunchReminderEnabled, true);
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.lunchReminderTime, '15:00');
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.dinnerReminderEnabled, true);
    assert.strictEqual(DEFAULT_NOTIFICATION_PREFERENCES.dinnerReminderTime, '22:00');
  });

  it('validates breakfast, lunch, and dinner reminder toggles and HH:MM times', () => {
    assert.deepStrictEqual(
      validateNotificationPreferences({
        breakfastReminderEnabled: false,
        breakfastReminderTime: '09:30',
        lunchReminderTime: '14:15',
        dinnerReminderEnabled: true,
        dinnerReminderTime: '21:45',
      }),
      {
        breakfastReminderEnabled: false,
        breakfastReminderTime: '09:30',
        lunchReminderTime: '14:15',
        dinnerReminderEnabled: true,
        dinnerReminderTime: '21:45',
      },
    );

    assert.throws(
      () => validateNotificationPreferences({ breakfastReminderEnabled: 'yes' }),
      NotificationValidationError,
    );
    assert.throws(
      () => validateNotificationPreferences({ lunchReminderTime: '25:00' }),
      NotificationValidationError,
    );
    assert.throws(
      () => validateNotificationPreferences({ dinnerReminderTime: '9:30' }),
      NotificationValidationError,
    );
  });

  it('evaluates each meal slot independently by time window, logged meal_type, and daily dedup', () => {
    // 10:00 IST (04:30 UTC): breakfast is due, lunch and dinner are before_time
    const atTenAmIst = new Date('2026-12-01T04:30:00.000Z');
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'breakfast',
        prefs: basePrefs,
        now: atTenAmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: [],
      }),
      { due: true, reason: 'due' },
    );
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'lunch',
        prefs: basePrefs,
        now: atTenAmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: [],
      }),
      { due: false, reason: 'before_time' },
    );

    // Breakfast already logged -> skipped even inside 10 AM window
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'breakfast',
        prefs: basePrefs,
        now: atTenAmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: ['breakfast'],
      }),
      { due: false, reason: 'meal_logged' },
    );

    // 15:00 IST (09:30 UTC): breakfast window (10:00+2h) has elapsed, lunch is due
    const atThreePmIst = new Date('2026-12-01T09:30:00.000Z');
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'breakfast',
        prefs: basePrefs,
        now: atThreePmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: [],
      }),
      { due: false, reason: 'window_elapsed' },
    );
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'lunch',
        prefs: basePrefs,
        now: atThreePmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: ['breakfast'],
      }),
      { due: true, reason: 'due' },
    );

    // 21:56 IST (16:26 UTC): dinner 22:00 due within 5m cron grace; skipped if already reminded today
    const nearTenPmIst = new Date('2026-12-01T16:26:00.000Z');
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'dinner',
        prefs: basePrefs,
        now: nearTenPmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: ['breakfast', 'lunch'],
        graceMs: 5 * 60_000,
      }),
      { due: true, reason: 'due' },
    );
    assert.deepStrictEqual(
      isMealSlotReminderDue({
        slot: 'dinner',
        prefs: { ...basePrefs, lastDinnerRemindedDate: '2026-12-01' },
        now: nearTenPmIst,
        timeZone: 'Asia/Kolkata',
        localDate: '2026-12-01',
        loggedMealTypes: [],
      }),
      { due: false, reason: 'already_reminded_today' },
    );
  });

  it('formats distinct playful meal reminder payloads per slot pointing to /meals', () => {
    const breakfast = formatMealSlotReminderNotification('breakfast', '2026-12-01');
    const lunch = formatMealSlotReminderNotification('lunch', '2026-12-01');
    const dinner = formatMealSlotReminderNotification('dinner', '2026-12-01');

    assert.notStrictEqual(breakfast.title, lunch.title);
    assert.notStrictEqual(lunch.title, dinner.title);
    assert.notStrictEqual(breakfast.tag, lunch.tag);
    assert.strictEqual(breakfast.url, '/meals');
    assert.strictEqual(lunch.url, '/meals');
    assert.strictEqual(dinner.url, '/meals');
    assert.strictEqual(breakfast.actions[0].title, 'Log breakfast');
    assert.strictEqual(lunch.actions[0].title, 'Log lunch');
    assert.strictEqual(dinner.actions[0].title, 'Log dinner');
  });
});
