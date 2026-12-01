'use client';

import { useCallback, useEffect, useRef } from 'react';
import { getBrowserTimezone, todayStr } from '@/lib/date';
import {
  MEAL_REMINDER_SLOTS,
  MEAL_SLOT_CONFIG,
  formatMealSlotReminderNotification,
  formatWaterReminderNotification,
  isMealSlotReminderDue,
  isWaterReminderDue,
} from '@/lib/notification-validation';
import {
  NOTIFICATIONS_UPDATED_EVENT,
  WATER_LOGGED_EVENT,
  getLastMealRemindedDate,
  getLastWaterLogMs,
  getLastWaterRemindedMs,
  readCachedNotificationPrefs,
  setLastMealRemindedDate,
  setLastWaterRemindedMs,
  showLocalNotification,
  subscribeBrowserPush,
  writeCachedNotificationPrefs,
} from '@/lib/notifications/client';
import type { NotificationPreferencesResponse } from '@/lib/types';

export function NotificationManager({ userId }: { userId?: string | null }) {
  const prefsRef = useRef<NotificationPreferencesResponse | null>(null);
  const waterTargetRef = useRef<number>(2500);
  const checkingRef = useRef(false);
  const pushSyncedRef = useRef(false);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications/preferences');
      if (!res.ok) return;
      const data = (await res.json()) as NotificationPreferencesResponse;

      if (data.migrationPending) {
        const cached = readCachedNotificationPrefs(userId);
        if (cached) {
          prefsRef.current = { ...data, ...cached };
        } else {
          prefsRef.current = data;
        }
      } else {
        prefsRef.current = data;
        writeCachedNotificationPrefs(data, userId);
      }

      if (
        !pushSyncedRef.current &&
        data.notificationsEnabled &&
        data.webPushConfigured &&
        data.vapidPublicKey &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        pushSyncedRef.current = true;
        const sub = await subscribeBrowserPush(data.vapidPublicKey).catch(() => null);
        if (sub) {
          await fetch('/api/notifications/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subscription: sub.toJSON() }),
          }).catch(() => {});
        }
      }
    } catch {
      const cached = readCachedNotificationPrefs(userId);
      if (cached) {
        prefsRef.current = {
          ...cached,
          subscriptionCount: 0,
          webPushConfigured: false,
          vapidPublicKey: null,
        };
      }
    }
  }, [userId]);

  const checkWaterReminder = useCallback(
    async (prefs: NotificationPreferencesResponse, timeZone: string | undefined, today: string) => {
      if (!prefs.waterReminderEnabled) return;

      const localRemindedMs = Math.max(
        getLastWaterRemindedMs(userId),
        prefs.lastWaterRemindedAt ? Date.parse(prefs.lastWaterRemindedAt) || 0 : 0,
      );
      const localWaterLogMs = getLastWaterLogMs(userId);

      const effectivePrefs = {
        ...prefs,
        lastWaterRemindedAt: localRemindedMs > 0 ? new Date(localRemindedMs).toISOString() : null,
      };
      const latestWaterLogAt = localWaterLogMs > 0 ? new Date(localWaterLogMs).toISOString() : null;

      const preCheck = isWaterReminderDue({
        prefs: { ...effectivePrefs, skipIfGoalMet: false },
        now: new Date(),
        timeZone,
        waterConsumedMl: 0,
        waterTargetMl: waterTargetRef.current,
        latestWaterLogAt,
      });

      if (!preCheck.due) return;

      let consumedMl = 0;
      const [waterRes, goalsRes] = await Promise.all([
        fetch(`/api/water?date=${encodeURIComponent(today)}`).catch(() => null),
        fetch('/api/goals').catch(() => null),
      ]);

      if (waterRes?.ok) {
        const val = await waterRes.json();
        consumedMl = typeof val === 'number' ? val : Number(val?.total || 0);
      }
      if (goalsRes?.ok) {
        const goals = await goalsRes.json();
        const target = Number(goals?.water_target_ml);
        if (Number.isFinite(target) && target > 0) {
          waterTargetRef.current = target;
        }
      }

      const finalCheck = isWaterReminderDue({
        prefs: effectivePrefs,
        now: new Date(),
        timeZone,
        waterConsumedMl: consumedMl,
        waterTargetMl: waterTargetRef.current,
        latestWaterLogAt,
      });

      if (!finalCheck.due) return;

      // Multi-tab lock: claim locally immediately before showing notification.
      const nowMs = Date.now();
      const latestCheckMs = Math.max(getLastWaterRemindedMs(userId), getLastWaterLogMs(userId));
      if (latestCheckMs > 0 && nowMs - latestCheckMs < prefs.waterIntervalMinutes * 60_000 - 5_000) {
        return;
      }

      setLastWaterRemindedMs(nowMs, userId);
      const payload = formatWaterReminderNotification({
        consumedMl,
        targetMl: waterTargetRef.current,
      });

      const shown = await showLocalNotification(payload);
      if (shown) {
        const ackRes = await fetch('/api/notifications/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'water' }),
        }).catch(() => null);
        if (ackRes?.ok && prefsRef.current) {
          const ackData = await ackRes.json().catch(() => null);
          if (ackData?.lastWaterRemindedAt) {
            prefsRef.current = {
              ...prefsRef.current,
              lastWaterRemindedAt: ackData.lastWaterRemindedAt,
            };
          }
        }
      }
    },
    [userId],
  );

  const checkMealReminders = useCallback(
    async (prefs: NotificationPreferencesResponse, timeZone: string | undefined, today: string) => {
      const effectivePrefs = { ...prefs };
      for (const slot of MEAL_REMINDER_SLOTS) {
        const { lastDateKey } = MEAL_SLOT_CONFIG[slot];
        if (getLastMealRemindedDate(slot, userId) === today) {
          effectivePrefs[lastDateKey] = today;
        }
      }

      const now = new Date();
      const candidateSlots = MEAL_REMINDER_SLOTS.filter(
        (slot) =>
          isMealSlotReminderDue({
            slot,
            prefs: effectivePrefs,
            now,
            timeZone,
            localDate: today,
            loggedMealTypes: [],
          }).due,
      );

      if (candidateSlots.length === 0) return;

      const mealsRes = await fetch(`/api/meals?date=${encodeURIComponent(today)}`).catch(() => null);
      if (!mealsRes?.ok) return;
      const meals = await mealsRes.json().catch(() => null);
      if (!Array.isArray(meals)) return;

      const loggedMealTypes = meals
        .map((m: { meal_type?: string }) => m?.meal_type)
        .filter((v): v is string => typeof v === 'string' && v.length > 0);

      for (const slot of candidateSlots) {
        const finalCheck = isMealSlotReminderDue({
          slot,
          prefs: effectivePrefs,
          now,
          timeZone,
          localDate: today,
          loggedMealTypes,
        });
        if (!finalCheck.due) continue;

        if (getLastMealRemindedDate(slot, userId) === today) {
          continue;
        }
        setLastMealRemindedDate(slot, today, userId);

        const shown = await showLocalNotification(formatMealSlotReminderNotification(slot, today));
        if (shown) {
          const ackRes = await fetch('/api/notifications/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'meal', slot, date: today }),
          }).catch(() => null);
          if (ackRes?.ok && prefsRef.current) {
            const ackData = await ackRes.json().catch(() => null);
            if (ackData?.remindedDate) {
              const { lastDateKey } = MEAL_SLOT_CONFIG[slot];
              prefsRef.current = {
                ...prefsRef.current,
                [lastDateKey]: ackData.remindedDate,
              };
            }
          }
        }
      }
    },
    [userId],
  );

  const checkAndNotify = useCallback(async () => {
    if (checkingRef.current) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const prefs = prefsRef.current;
    if (!prefs || !prefs.notificationsEnabled) return;

    checkingRef.current = true;
    try {
      const timeZone = getBrowserTimezone() || undefined;
      const today = todayStr();
      await checkWaterReminder(prefs, timeZone, today);
      await checkMealReminders(prefs, timeZone, today);
    } finally {
      checkingRef.current = false;
    }
  }, [checkMealReminders, checkWaterReminder]);

  useEffect(() => {
    let active = true;
    loadPreferences().then(() => {
      if (active) checkAndNotify();
    });

    const interval = window.setInterval(() => {
      checkAndNotify();
    }, 60_000);

    const onUpdated = (e: Event) => {
      const custom = e as CustomEvent<NotificationPreferencesResponse>;
      if (custom.detail) {
        prefsRef.current = custom.detail;
        pushSyncedRef.current = false;
      } else {
        loadPreferences();
      }
    };

    const onWaterLogged = () => {
      // Water logged event already recorded in localStorage by WaterTracker; just refresh timing awareness.
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadPreferences().then(() => checkAndNotify());
      }
    };

    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
    window.addEventListener(WATER_LOGGED_EVENT, onWaterLogged);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(WATER_LOGGED_EVENT, onWaterLogged);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [checkAndNotify, loadPreferences]);

  return null;
}
