'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, Droplets, Loader2, Send, UtensilsCrossed } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useProfile } from '@/lib/context/ProfileContext';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MEAL_REMINDER_SLOTS,
  MEAL_SLOT_CONFIG,
  WATER_REMINDER_INTERVAL_LABELS,
  WATER_REMINDER_INTERVALS,
  formatWaterReminderNotification,
  isValidHHMM,
  isValidWaterReminderInterval,
  type MealReminderSlot,
  type NotificationPreferences,
  type NotificationPreferencesUpdate,
} from '@/lib/notification-validation';
import {
  NOTIFICATIONS_UPDATED_EVENT,
  getNotificationSupport,
  hasBrowserPushSubscription,
  readCachedNotificationPrefs,
  readCachedNotificationSnapshot,
  setLastWaterRemindedMs,
  showLocalWaterNotification,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
  writeCachedNotificationPrefs,
  writeCachedNotificationSnapshot,
} from '@/lib/notifications/client';
import type { NotificationPreferencesResponse } from '@/lib/types';

type NotificationSupport = ReturnType<typeof getNotificationSupport>;

type InlineMessage = {
  tone: 'info' | 'warning' | 'error' | 'success';
  text: string;
};

const INTERVAL_ITEMS: Record<string, string> = Object.fromEntries(
  WATER_REMINDER_INTERVALS.map((minutes) => [
    String(minutes),
    WATER_REMINDER_INTERVAL_LABELS[minutes],
  ]),
);

const INITIAL_PREFS: NotificationPreferencesResponse = {
  ...DEFAULT_NOTIFICATION_PREFERENCES,
  subscriptionCount: 0,
  webPushConfigured: false,
  vapidPublicKey: null,
  migrationPending: false,
};

const INITIAL_SUPPORT: NotificationSupport = {
  supported: false,
  pushSupported: false,
  permission: 'unsupported',
  iosNeedsInstall: false,
};

const MEAL_SLOT_DESCRIPTIONS: Record<MealReminderSlot, { hint: string; timeHint: string }> = {
  breakfast: {
    hint: "Remind if breakfast isn't logged yet",
    timeHint: 'Default 10:00 AM',
  },
  lunch: {
    hint: "Remind if lunch isn't logged yet",
    timeHint: 'Default 3:00 PM',
  },
  dinner: {
    hint: "Remind if dinner isn't logged yet",
    timeHint: 'Default 10:00 PM',
  },
};

function toPlainPreferences(prefs: NotificationPreferences): NotificationPreferences {
  return {
    notificationsEnabled: prefs.notificationsEnabled,
    waterReminderEnabled: prefs.waterReminderEnabled,
    waterIntervalMinutes: prefs.waterIntervalMinutes,
    quietHoursEnabled: prefs.quietHoursEnabled,
    quietHoursStart: prefs.quietHoursStart,
    quietHoursEnd: prefs.quietHoursEnd,
    skipIfGoalMet: prefs.skipIfGoalMet,
    lastWaterRemindedAt: prefs.lastWaterRemindedAt,
    breakfastReminderEnabled: prefs.breakfastReminderEnabled,
    breakfastReminderTime: prefs.breakfastReminderTime,
    lastBreakfastRemindedDate: prefs.lastBreakfastRemindedDate,
    lunchReminderEnabled: prefs.lunchReminderEnabled,
    lunchReminderTime: prefs.lunchReminderTime,
    lastLunchRemindedDate: prefs.lastLunchRemindedDate,
    dinnerReminderEnabled: prefs.dinnerReminderEnabled,
    dinnerReminderTime: prefs.dinnerReminderTime,
    lastDinnerRemindedDate: prefs.lastDinnerRemindedDate,
  };
}

function formatWaterLiters(targetMl: number): string {
  return (targetMl / 1000).toFixed(2).replace(/\.?0+$/, '');
}

export function NotificationSettings() {
  const { profile, goals } = useProfile();
  const userId = typeof profile?.user_id === 'string' ? profile.user_id : undefined;

  const rawWaterTarget = Number(goals?.water_target_ml);
  const waterTargetMl = Number.isFinite(rawWaterTarget) && rawWaterTarget > 0 ? rawWaterTarget : 2500;
  const waterTargetLiters = formatWaterLiters(waterTargetMl);

  const [prefs, setPrefs] = useState<NotificationPreferencesResponse>(INITIAL_PREFS);
  const [support, setSupport] = useState<NotificationSupport>(INITIAL_SUPPORT);
  const [deviceSubscribed, setDeviceSubscribed] = useState<boolean | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [quietStartInput, setQuietStartInput] = useState(DEFAULT_NOTIFICATION_PREFERENCES.quietHoursStart);
  const [quietEndInput, setQuietEndInput] = useState(DEFAULT_NOTIFICATION_PREFERENCES.quietHoursEnd);
  const [mealTimeInputs, setMealTimeInputs] = useState<Record<MealReminderSlot, string>>({
    breakfast: DEFAULT_NOTIFICATION_PREFERENCES.breakfastReminderTime,
    lunch: DEFAULT_NOTIFICATION_PREFERENCES.lunchReminderTime,
    dinner: DEFAULT_NOTIFICATION_PREFERENCES.dinnerReminderTime,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);
  const [mealTimeError, setMealTimeError] = useState<Partial<Record<MealReminderSlot, string>>>({});
  const [migrationNotice, setMigrationNotice] = useState<string | null>(null);
  const [inlineMessage, setInlineMessage] = useState<InlineMessage | null>(null);

  const prefsRef = useRef<NotificationPreferencesResponse>(INITIAL_PREFS);
  const userIdRef = useRef<string | undefined>(userId);
  const userEditedRef = useRef(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (userId) {
      userIdRef.current = userId;
    }
  }, [userId]);

  const applyPrefs = useCallback((next: NotificationPreferencesResponse) => {
    const normalized: NotificationPreferencesResponse = {
      ...INITIAL_PREFS,
      ...next,
    };
    prefsRef.current = normalized;
    setPrefs(normalized);
    setQuietStartInput(normalized.quietHoursStart);
    setQuietEndInput(normalized.quietHoursEnd);
    setMealTimeInputs({
      breakfast: normalized.breakfastReminderTime,
      lunch: normalized.lunchReminderTime,
      dinner: normalized.dinnerReminderTime,
    });
  }, []);

  const flashSaved = useCallback(() => {
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
    }
    setSavedFlash(true);
    savedTimerRef.current = setTimeout(() => {
      setSavedFlash(false);
    }, 2500);
  }, []);

  useEffect(() => {
    setSupport(getNotificationSupport());
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadPreferences = async () => {
      setLoading(true);
      try {
        // Hydrate from local session + localStorage snapshot in ~1-5ms before any network or SW call.
        const sessionRes = await createClient().auth.getSession().catch(() => null);
        if (cancelled) return;

        const sessionUserId = sessionRes?.data?.session?.user?.id ?? userIdRef.current;
        if (sessionUserId) {
          userIdRef.current = sessionUserId;
          const cachedSnapshot = readCachedNotificationSnapshot(sessionUserId);
          if (cachedSnapshot && !userEditedRef.current) {
            applyPrefs(cachedSnapshot);
            setHydrated(true);
          }
        }

        const deviceSubPromise = hasBrowserPushSubscription().then((hasDeviceSub) => {
          if (!cancelled) setDeviceSubscribed(hasDeviceSub);
          return hasDeviceSub;
        });

        const [res] = await Promise.all([
          fetch('/api/notifications/preferences'),
          deviceSubPromise,
        ]);
        if (!res.ok) {
          throw new Error('Failed to load notification preferences');
        }
        const data = (await res.json()) as NotificationPreferencesResponse;
        if (cancelled) return;

        const currentUserId = userIdRef.current ?? sessionUserId;
        if (data.migrationPending) {
          const cached = readCachedNotificationPrefs(currentUserId) ?? readCachedNotificationPrefs();
          const merged: NotificationPreferencesResponse = cached ? { ...data, ...cached } : data;
          applyPrefs(merged);
          writeCachedNotificationSnapshot(merged, currentUserId);
          setMigrationNotice(
            'Notification database tables are not applied yet. Changes are saved locally on this device.',
          );
        } else {
          applyPrefs(data);
          writeCachedNotificationPrefs(toPlainPreferences(data), currentUserId);
          writeCachedNotificationSnapshot(data, currentUserId);
          setMigrationNotice(null);
        }
        setHydrated(true);
        setSaveError(null);
      } catch {
        if (cancelled) return;
        const currentUserId = userIdRef.current;
        const cached =
          readCachedNotificationSnapshot(currentUserId) ??
          readCachedNotificationPrefs(currentUserId) ??
          readCachedNotificationPrefs();
        if (cached) {
          applyPrefs({ ...INITIAL_PREFS, ...cached });
        }
        setHydrated(true);
        setSaveError('Could not load saved notification preferences from the server.');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, [applyPrefs]);

  useEffect(() => {
    if (loading || !userId || userEditedRef.current) return;
    if (prefsRef.current.migrationPending) {
      const cached = readCachedNotificationPrefs(userId);
      if (cached) {
        applyPrefs({ ...prefsRef.current, ...cached });
      }
    } else {
      writeCachedNotificationPrefs(toPlainPreferences(prefsRef.current), userId);
      writeCachedNotificationSnapshot(prefsRef.current, userId);
    }
  }, [applyPrefs, loading, userId]);

  const persistPreferences = useCallback(
    async (
      patch: NotificationPreferencesUpdate,
      options?: {
        subscriptionCountOverride?: number;
        inlineSuccessOrWarning?: InlineMessage | null;
      },
    ) => {
      const previous = prefsRef.current;
      const nowIso = patch.waterReminderEnabled === true && !previous.waterReminderEnabled
        ? new Date().toISOString()
        : previous.lastWaterRemindedAt;

      const effectiveUserId = userIdRef.current ?? userId;
      if (patch.waterReminderEnabled === true && !previous.waterReminderEnabled) {
        setLastWaterRemindedMs(Date.now(), effectiveUserId);
      }

      const optimistic: NotificationPreferencesResponse = {
        ...previous,
        ...patch,
        lastWaterRemindedAt: nowIso,
        ...(options?.subscriptionCountOverride !== undefined
          ? { subscriptionCount: options.subscriptionCountOverride }
          : {}),
      };

      userEditedRef.current = true;
      applyPrefs(optimistic);
      setHydrated(true);
      setSaving(true);
      setSavedFlash(false);
      setSaveError(null);

      try {
        const res = await fetch('/api/notifications/preferences', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => null);

        if (res.status === 503 || data?.migrationPending) {
          const cachedState: NotificationPreferencesResponse = {
            ...optimistic,
            migrationPending: true,
          };
          applyPrefs(cachedState);
          writeCachedNotificationPrefs(toPlainPreferences(cachedState), effectiveUserId);
          writeCachedNotificationSnapshot(cachedState, effectiveUserId);
          window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: cachedState }));
          setMigrationNotice(
            'Saved locally on this device (database migration pending, so settings will not sync across devices yet).',
          );
          if (options?.inlineSuccessOrWarning !== undefined) {
            setInlineMessage(options.inlineSuccessOrWarning);
          }
          flashSaved();
          return;
        }

        if (!res.ok || !data) {
          applyPrefs(previous);
          setSaveError(data?.error || 'Could not save notification preferences. Please try again.');
          return;
        }

        const saved: NotificationPreferencesResponse = {
          ...(data as NotificationPreferencesResponse),
          ...(options?.subscriptionCountOverride !== undefined
            ? { subscriptionCount: options.subscriptionCountOverride }
            : {}),
        };
        applyPrefs(saved);
        writeCachedNotificationPrefs(toPlainPreferences(saved), effectiveUserId);
        writeCachedNotificationSnapshot(saved, effectiveUserId);
        window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: saved }));
        setMigrationNotice(null);
        if (options?.inlineSuccessOrWarning !== undefined) {
          setInlineMessage(options.inlineSuccessOrWarning);
        }
        flashSaved();
      } catch {
        if (previous.migrationPending) {
          const cachedState: NotificationPreferencesResponse = {
            ...optimistic,
            migrationPending: true,
          };
          applyPrefs(cachedState);
          writeCachedNotificationPrefs(toPlainPreferences(cachedState), effectiveUserId);
          writeCachedNotificationSnapshot(cachedState, effectiveUserId);
          window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: cachedState }));
          setMigrationNotice('Saved locally on this device while offline.');
          flashSaved();
          return;
        }
        applyPrefs(previous);
        setSaveError('Network error while saving preferences. Please try again.');
      } finally {
        setSaving(false);
      }
    },
    [applyPrefs, flashSaved, userId],
  );

  const handleMasterToggle = async (nextChecked: boolean) => {
    if (nextChecked) {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        const nextSupport = getNotificationSupport();
        setSupport(nextSupport);
        setInlineMessage({
          tone: 'warning',
          text: nextSupport.iosNeedsInstall
            ? 'Install CalFlow to your Home Screen first (Share -> Add to Home Screen), then open the installed app to enable notifications.'
            : 'Browser notifications are not supported on this browser.',
        });
        return;
      }

      // Request permission immediately in the user-gesture handler before any await or state update.
      const permissionPromise =
        Notification.permission === 'default'
          ? Notification.requestPermission()
          : Promise.resolve(Notification.permission);

      setInlineMessage(null);
      setSaveError(null);

      const permission = await permissionPromise;
      const nextSupport = getNotificationSupport();
      setSupport(nextSupport);

      if (permission === 'denied') {
        setInlineMessage({
          tone: 'error',
          text: 'Notifications are blocked in your browser. Open site settings for CalFlow, set Notifications to Allow, and try again.',
        });
        return;
      }

      if (permission !== 'granted') {
        setInlineMessage({
          tone: 'warning',
          text: 'Permission prompt was dismissed. Toggle Enable notifications again and choose Allow when prompted.',
        });
        return;
      }

      setSaving(true);
      let nextSubscriptionCount = prefsRef.current.subscriptionCount;
      let pushNotice: InlineMessage | null = null;

      if (prefsRef.current.webPushConfigured && prefsRef.current.vapidPublicKey && nextSupport.pushSupported) {
        try {
          const sub = await subscribeBrowserPush(prefsRef.current.vapidPublicKey);
          if (sub) {
            const subRes = await fetch('/api/notifications/subscribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ subscription: sub.toJSON() }),
            });
            const subData = await subRes.json().catch(() => null);
            if (subRes.ok && typeof subData?.subscriptionCount === 'number') {
              nextSubscriptionCount = subData.subscriptionCount;
              setDeviceSubscribed(true);
            } else if (subRes.status !== 503) {
              pushNotice = {
                tone: 'warning',
                text: 'In-app notifications enabled, but background push registration failed for this device.',
              };
            }
          }
        } catch {
          pushNotice = {
            tone: 'warning',
            text: 'In-app notifications enabled, though background push could not be registered.',
          };
        }
      }

      await persistPreferences(
        { notificationsEnabled: true },
        {
          subscriptionCountOverride: nextSubscriptionCount,
          inlineSuccessOrWarning: pushNotice,
        },
      );
      return;
    }

    setInlineMessage(null);
    setSaveError(null);
    setSaving(true);
    let nextSubscriptionCount = prefsRef.current.subscriptionCount;

    try {
      const endpoint = await unsubscribeBrowserPush().catch(() => null);
      if (endpoint) {
        const delRes = await fetch('/api/notifications/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        });
        const delData = await delRes.json().catch(() => null);
        if (delRes.ok && typeof delData?.subscriptionCount === 'number') {
          nextSubscriptionCount = delData.subscriptionCount;
        }
      }
      setDeviceSubscribed(false);
    } catch {
      // Keep turning notifications off even if push endpoint cleanup fails.
    }

    await persistPreferences(
      { notificationsEnabled: false },
      { subscriptionCountOverride: nextSubscriptionCount },
    );
  };

  const handleSendTest = async () => {
    // Request permission synchronously if needed so the browser user gesture is preserved.
    let permissionPromise: Promise<NotificationPermission> | null = null;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      permissionPromise = Notification.requestPermission();
    }

    setTesting(true);
    setInlineMessage(null);

    try {
      if (permissionPromise) {
        await permissionPromise;
        setSupport(getNotificationSupport());
      }

      const res = await fetch('/api/notifications/test', { method: 'POST' });
      const data = await res.json().catch(() => null);

      if (res.ok && data && typeof data.sent === 'number' && data.sent > 0) {
        setInlineMessage({
          tone: 'success',
          text: `Test push sent to ${data.sent} subscribed ${data.sent === 1 ? 'device' : 'devices'}. Background closed-app push is active.`,
        });
        return;
      }

      const preview = formatWaterReminderNotification({
        consumedMl: 0,
        targetMl: waterTargetMl,
      });
      const shown = await showLocalWaterNotification({
        ...preview,
        title: 'CalFlow Water Reminder Test',
      });

      if (shown) {
        const serverPushConfigured = Boolean(data?.webPushConfigured ?? prefsRef.current.webPushConfigured);
        setInlineMessage({
          tone: 'info',
          text: serverPushConfigured
            ? 'Local preview shown (app-open only). No background push subscription was reached — toggle notifications off and on to register this device for closed-app push.'
            : 'Local preview shown (app-open only). Closed-app background push is not configured on this server.',
        });
      } else {
        setInlineMessage({
          tone: 'warning',
          text: 'Could not display a local notification preview. Verify notification permission is allowed for CalFlow.',
        });
      }
    } catch {
      const preview = formatWaterReminderNotification({
        consumedMl: 0,
        targetMl: waterTargetMl,
      });
      const shown = await showLocalWaterNotification({
        ...preview,
        title: 'CalFlow Water Reminder Test',
      });
      setInlineMessage(
        shown
          ? {
              tone: 'info',
              text: 'Local preview shown (app-open only; server push check failed).',
            }
          : {
              tone: 'error',
              text: 'Failed to send test notification. Please try again.',
            },
      );
    } finally {
      setTesting(false);
    }
  };

  const handleTimeChange = (field: 'quietHoursStart' | 'quietHoursEnd', value: string) => {
    if (field === 'quietHoursStart') {
      setQuietStartInput(value);
    } else {
      setQuietEndInput(value);
    }

    if (!isValidHHMM(value)) {
      setTimeError('Please enter a valid 24-hour time (HH:MM).');
      return;
    }

    setTimeError(null);
    if (value !== prefs[field]) {
      void persistPreferences({ [field]: value });
    }
  };

  const handleMealTimeChange = (slot: MealReminderSlot, value: string) => {
    setMealTimeInputs((prev) => ({ ...prev, [slot]: value }));
    if (!isValidHHMM(value)) {
      setMealTimeError((prev) => ({
        ...prev,
        [slot]: 'Please enter a valid 24-hour time (HH:MM).',
      }));
      return;
    }

    setMealTimeError((prev) => {
      if (!prev[slot]) return prev;
      const next = { ...prev };
      delete next[slot];
      return next;
    });

    const { timeKey } = MEAL_SLOT_CONFIG[slot];
    if (value !== prefs[timeKey]) {
      void persistPreferences({ [timeKey]: value });
    }
  };

  const handleQuietHoursToggle = (checked: boolean) => {
    setTimeError(null);
    const patch: NotificationPreferencesUpdate = {
      quietHoursEnabled: checked,
    };
    if (checked) {
      patch.quietHoursStart = isValidHHMM(quietStartInput) ? quietStartInput : prefs.quietHoursStart;
      patch.quietHoursEnd = isValidHHMM(quietEndInput) ? quietEndInput : prefs.quietHoursEnd;
    }
    void persistPreferences(patch);
  };

  const isInitializing = !hydrated && loading;
  const masterChecked =
    support.permission === 'granted' &&
    (prefs.notificationsEnabled || (!hydrated && deviceSubscribed === true));
  const waterControlsDisabled = isInitializing || saving || !prefs.notificationsEnabled;
  const showWaterOptions = prefs.notificationsEnabled && prefs.waterReminderEnabled;

  const renderStatusBadge = () => {
    if (isInitializing) {
      return (
        <Badge variant="secondary" className="gap-1.5">
          <Loader2 className="h-3 w-3 animate-spin" />
          Checking…
        </Badge>
      );
    }
    if (support.iosNeedsInstall) {
      return (
        <Badge
          variant="outline"
          className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        >
          Install to Home Screen
        </Badge>
      );
    }
    if (support.permission === 'denied') {
      return <Badge variant="destructive">Blocked in browser</Badge>;
    }
    if (masterChecked) {
      return (
        <Badge
          variant="outline"
          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
        >
          Enabled
        </Badge>
      );
    }
    return <Badge variant="secondary">Off</Badge>;
  };

  const inlineMessageClasses: Record<InlineMessage['tone'], string> = {
    info: 'border-border bg-muted/40 text-muted-foreground',
    success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    warning: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    error: 'border-destructive/30 bg-destructive/10 text-destructive',
  };

  return (
    <div className="space-y-6">
      <Card className="shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-primary/10 p-2">
                <Bell className="h-4 w-4 text-primary" />
              </span>
              <div>
                <CardTitle className="text-base">Notifications</CardTitle>
                <CardDescription className="text-xs">
                  Device permissions and delivery status
                </CardDescription>
              </div>
            </div>
            {renderStatusBadge()}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isInitializing ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full rounded-xl" />
              <div className="flex items-center justify-between gap-3 border-t pt-4">
                <Skeleton className="h-9 w-40 rounded-lg" />
                <Skeleton className="h-4 w-44" />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3">
                <div className="min-w-0 space-y-0.5">
                  <Label htmlFor="master-notifications-toggle" className="cursor-pointer text-sm font-medium">
                    Enable notifications
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Allow CalFlow to remind you on this device
                  </p>
                </div>
                <Switch
                  id="master-notifications-toggle"
                  checked={masterChecked}
                  disabled={saving || support.iosNeedsInstall || !support.supported}
                  onCheckedChange={(checked) => void handleMasterToggle(checked)}
                />
              </div>

              {support.iosNeedsInstall && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  On iPhone and iPad, tap Share -&gt; Add to Home Screen, then open CalFlow from your Home Screen to enable notifications.
                </p>
              )}

              {!support.iosNeedsInstall && !support.supported && (
                <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  Browser notifications are not supported in this browser.
                </p>
              )}

              {support.permission === 'denied' && !support.iosNeedsInstall && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  Notifications are currently blocked by your browser. Allow notifications for CalFlow in site settings, then toggle again.
                </p>
              )}

              {prefs.notificationsEnabled && support.permission === 'default' && !support.iosNeedsInstall && (
                <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  Notifications are enabled on your account, but this browser has not granted permission yet. Toggle Enable notifications on to allow this device.
                </p>
              )}

              {inlineMessage && (
                <p className={`rounded-lg border px-3 py-2 text-xs ${inlineMessageClasses[inlineMessage.tone]}`}>
                  {inlineMessage.text}
                </p>
              )}

              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testing || (!masterChecked && !(prefs.notificationsEnabled && prefs.subscriptionCount > 0))}
                  onClick={() => void handleSendTest()}
                  className="w-full sm:w-auto"
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {testing ? 'Sending...' : 'Send test notification'}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {deviceSubscribed
                    ? prefs.subscriptionCount > 1
                      ? `Subscribed on this device (${prefs.subscriptionCount} devices total)`
                      : 'Subscribed on this device (closed-app push active)'
                    : prefs.webPushConfigured
                      ? prefs.subscriptionCount > 0
                        ? `Closed-app push active on ${prefs.subscriptionCount} other ${prefs.subscriptionCount === 1 ? 'device' : 'devices'}`
                        : 'Web Push ready — enable on this device for closed-app alerts'
                      : 'In-app reminders while CalFlow is open'}
                </span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-blue-500/10 p-2">
                <Droplets className="h-4 w-4 text-blue-500" />
              </span>
              <div>
                <CardTitle className="text-base">Water Reminder</CardTitle>
                <CardDescription className="text-xs">
                  Daily goal: {waterTargetLiters} L
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {saving && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving...
                </span>
              )}
              {!saving && savedFlash && (
                <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Saved
                </span>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {isInitializing ? (
            <Skeleton className="h-14 w-full rounded-xl" />
          ) : (
            <>
              {!prefs.notificationsEnabled && (
                <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  Enable notifications above first to turn on water reminders.
                </p>
              )}

              {migrationNotice && (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {migrationNotice}
                </p>
              )}

              {saveError && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                  {saveError}
                </p>
              )}

              <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3">
                <div className="min-w-0 space-y-0.5">
                  <Label htmlFor="water-reminder-toggle" className="cursor-pointer text-sm font-medium">
                    Water reminder
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Send periodic hydration reminders during the day
                  </p>
                </div>
                <Switch
                  id="water-reminder-toggle"
                  checked={prefs.waterReminderEnabled}
                  disabled={waterControlsDisabled}
                  onCheckedChange={(checked) => void persistPreferences({ waterReminderEnabled: checked })}
                />
              </div>

              {showWaterOptions && (
                <>
                  <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="water-interval-select" className="text-sm font-medium">
                        Remind me every
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Resets automatically when you log water
                      </p>
                    </div>
                    <Select
                      value={String(prefs.waterIntervalMinutes)}
                      items={INTERVAL_ITEMS}
                      disabled={waterControlsDisabled}
                      onValueChange={(value) => {
                        if (!value) return;
                        const nextInterval = Number(value);
                        if (isValidWaterReminderInterval(nextInterval) && nextInterval !== prefs.waterIntervalMinutes) {
                          void persistPreferences({ waterIntervalMinutes: nextInterval });
                        }
                      }}
                    >
                      <SelectTrigger id="water-interval-select" className="w-full sm:w-48">
                        <SelectValue placeholder="Select interval" />
                      </SelectTrigger>
                      <SelectContent>
                        {WATER_REMINDER_INTERVALS.map((minutes) => (
                          <SelectItem key={minutes} value={String(minutes)}>
                            {WATER_REMINDER_INTERVAL_LABELS[minutes]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3">
                    <div className="min-w-0 space-y-0.5">
                      <Label htmlFor="skip-goal-met-toggle" className="cursor-pointer text-sm font-medium">
                        Skip when daily goal is met
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Pause reminders once you reach {waterTargetLiters} L for the day
                      </p>
                    </div>
                    <Switch
                      id="skip-goal-met-toggle"
                      checked={prefs.skipIfGoalMet}
                      disabled={waterControlsDisabled}
                      onCheckedChange={(checked) => void persistPreferences({ skipIfGoalMet: checked })}
                    />
                  </div>

                  <div className="space-y-3 rounded-xl border bg-muted/30 px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 space-y-0.5">
                        <Label htmlFor="quiet-hours-toggle" className="cursor-pointer text-sm font-medium">
                          Quiet hours
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Silence reminders during your rest window
                        </p>
                      </div>
                      <Switch
                        id="quiet-hours-toggle"
                        checked={prefs.quietHoursEnabled}
                        disabled={waterControlsDisabled}
                        onCheckedChange={handleQuietHoursToggle}
                      />
                    </div>

                    {prefs.quietHoursEnabled && (
                      <div className="space-y-2 border-t pt-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="quiet-hours-start" className="text-xs text-muted-foreground">
                              From
                            </Label>
                            <Input
                              id="quiet-hours-start"
                              type="time"
                              value={quietStartInput}
                              disabled={waterControlsDisabled}
                              aria-invalid={Boolean(timeError)}
                              onChange={(e) => handleTimeChange('quietHoursStart', e.target.value)}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="quiet-hours-end" className="text-xs text-muted-foreground">
                              To
                            </Label>
                            <Input
                              id="quiet-hours-end"
                              type="time"
                              value={quietEndInput}
                              disabled={waterControlsDisabled}
                              aria-invalid={Boolean(timeError)}
                              onChange={(e) => handleTimeChange('quietHoursEnd', e.target.value)}
                            />
                          </div>
                        </div>
                        {timeError && <p className="text-xs font-medium text-destructive">{timeError}</p>}
                        {!timeError && quietStartInput === quietEndInput && (
                          <p className="text-xs text-muted-foreground">
                            From and To times match, so quiet hours will not pause reminders.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-amber-500/10 p-2">
                <UtensilsCrossed className="h-4 w-4 text-amber-500" />
              </span>
              <div>
                <CardTitle className="text-base">Meal Reminders</CardTitle>
                <CardDescription className="text-xs">
                  Breakfast, lunch &amp; dinner check-ins if not logged yet
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {saving && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving...
                </span>
              )}
              {!saving && savedFlash && (
                <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Saved
                </span>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isInitializing ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : (
            <>
              {!prefs.notificationsEnabled && (
                <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  Enable notifications above first to receive meal reminders.
                </p>
              )}

              {MEAL_REMINDER_SLOTS.map((slot) => {
                const config = MEAL_SLOT_CONFIG[slot];
                const meta = MEAL_SLOT_DESCRIPTIONS[slot];
                const enabled = prefs[config.enabledKey];
                const showSlotTime = prefs.notificationsEnabled && enabled;
                const slotError = mealTimeError[slot];
                const toggleId = `${slot}-reminder-toggle`;
                const timeId = `${slot}-reminder-time`;

                return (
                  <div key={slot} className="space-y-3 rounded-xl border bg-muted/30 px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 space-y-0.5">
                        <Label htmlFor={toggleId} className="cursor-pointer text-sm font-medium">
                          {config.label}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {meta.hint}
                        </p>
                      </div>
                      <Switch
                        id={toggleId}
                        checked={enabled}
                        disabled={waterControlsDisabled}
                        onCheckedChange={(checked) =>
                          void persistPreferences({ [config.enabledKey]: checked })
                        }
                      />
                    </div>

                    {showSlotTime && (
                      <div className="space-y-2 border-t pt-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div className="space-y-0.5">
                            <Label htmlFor={timeId} className="text-xs text-muted-foreground">
                              Remind at ({meta.timeHint})
                            </Label>
                          </div>
                          <Input
                            id={timeId}
                            type="time"
                            value={mealTimeInputs[slot]}
                            disabled={waterControlsDisabled}
                            aria-invalid={Boolean(slotError)}
                            onChange={(e) => handleMealTimeChange(slot, e.target.value)}
                            className="w-full sm:w-40"
                          />
                        </div>
                        {slotError && <p className="text-xs font-medium text-destructive">{slotError}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
