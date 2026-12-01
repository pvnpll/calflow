'use client';

import { useCallback, useEffect, useRef } from 'react';
import { getBrowserTimezone, todayStr } from '@/lib/date';
import {
  formatMealReminderNotification,
  formatWaterReminderNotification,
  isMealReminderDue,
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

      // Fast pre-check before hitting network for hydration totals.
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

  const checkMealReminder = useCallback(
    async (prefs: NotificationPreferencesResponse, timeZone: string | undefined, today: string) => {
      if (!prefs.mealReminderEnabled) return;

      const remindedDate =
        getLastMealRemindedDate(userId) === today
          ? today
          : prefs.lastMealRemindedDate;

      const effectivePrefs = {
        ...prefs,
        lastMealRemindedDate: remindedDate,
      };

      // Fast pre-check before hitting /api/meals during daytime hours.
      const preCheck = isMealReminderDue({
        prefs: effectivePrefs,
        now: new Date(),
        timeZone,
        localDate: today,
        mealsLoggedCount: 0,
      });

      if (!preCheck.due) return;

      const mealsRes = await fetch(`/api/meals?date=${encodeURIComponent(today)}`).catch(() => null);
      if (!mealsRes?.ok) return;
      const meals = await mealsRes.json().catch(() => null);
      if (!Array.isArray(meals)) return;
      const mealsLoggedCount = meals.length;

      const finalCheck = isMealReminderDue({
        prefs: effectivePrefs,
        now: new Date(),
        timeZone,
        localDate: today,
        mealsLoggedCount,
      });

      if (!finalCheck.due) return;

      // Multi-tab lock: claim locally immediately before showing notification.
      if (getLastMealRemindedDate(userId) === today) {
        return;
      }
      setLastMealRemindedDate(today, userId);

      const shown = await showLocalNotification(formatMealReminderNotification());
      if (shown) {
        const ackRes = await fetch('/api/notifications/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'meal', date: today }),
        }).catch(() => null);
        if (ackRes?.ok && prefsRef.current) {
          const ackData = await ackRes.json().catch(() => null);
          if (ackData?.lastMealRemindedDate) {
            prefsRef.current = {
              ...prefsRef.current,
              lastMealRemindedDate: ackData.lastMealRemindedDate,
            };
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
      await checkMealReminder(prefs, timeZone, today);
    } finally {
      checkingRef.current = false;
    }
  }, [checkMealReminder, checkWaterReminder]);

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
