'use client';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type MealReminderSlot,
  type NotificationPreferences,
} from '@/lib/notification-validation';
import { isIosUserAgent, readBrowserPwaEnvironment } from '@/lib/pwa-install';
import type { NotificationPreferencesResponse } from '@/lib/types';

export const NOTIFICATIONS_UPDATED_EVENT = 'calflow:notifications-updated';
export const WATER_LOGGED_EVENT = 'calflow:water-logged';

const PREFS_CACHE_PREFIX = 'calflow_notification_prefs';
const SNAPSHOT_CACHE_PREFIX = 'calflow_notification_snapshot';
const LAST_REMINDED_PREFIX = 'calflow_last_water_reminded_ms';
const LAST_WATER_LOG_PREFIX = 'calflow_last_water_log_ms';
const LAST_MEAL_DATE_PREFIX = 'calflow_last_meal_reminded_date';

function scopedKey(prefix: string, userId?: string | null): string {
  return userId ? `${prefix}:${userId}` : prefix;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const env = readBrowserPwaEnvironment();
  if (!isIosUserAgent(env.userAgent, env.platform, env.maxTouchPoints)) return false;
  return !(env.matchMediaStandalone || env.navigatorStandalone);
}

export function getNotificationSupport(): {
  supported: boolean;
  pushSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  iosNeedsInstall: boolean;
} {
  if (typeof window === 'undefined') {
    return { supported: false, pushSupported: false, permission: 'unsupported', iosNeedsInstall: false };
  }
  const iosNeedsInstall = isIosNonStandalone();
  const supported = 'Notification' in window;
  const pushSupported =
    supported && 'serviceWorker' in navigator && 'PushManager' in window;

  return {
    supported,
    pushSupported,
    permission: supported ? Notification.permission : 'unsupported',
    iosNeedsInstall,
  };
}

async function ensureServiceWorkerReady(timeoutMs = 4000): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) {
      await navigator.serviceWorker.register('/sw.js');
    }
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch {
    return null;
  }
}

export async function subscribeBrowserPush(vapidPublicKey: string): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  const registration = await ensureServiceWorkerReady();
  if (!registration) return null;
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;

  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  const registration = await ensureServiceWorkerReady(2000);
  if (!registration) return null;
  const existing = await registration.pushManager.getSubscription();
  if (!existing) return null;

  const endpoint = existing.endpoint;
  await existing.unsubscribe();
  return endpoint;
}

export async function hasBrowserPushSubscription(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false;
  }
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.getRegistration(),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1000)),
    ]);
    if (!registration) return false;
    const sub = await registration.pushManager.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export async function showLocalNotification(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  actions?: Array<{ action: string; title: string }>;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & {
    renotify?: boolean;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: payload.body,
    icon: '/icon-192x192.png',
    badge: '/icon-192x192.png',
    tag: payload.tag || 'calflow-water-reminder',
    renotify: true,
    data: { url: payload.url || '/dashboard' },
    actions: payload.actions ?? [
      { action: 'log-water-250', title: '+250 ml' },
      { action: 'open-app', title: 'Open CalFlow' },
    ],
  };

  if ('serviceWorker' in navigator) {
    try {
      const registration = await ensureServiceWorkerReady(1500);
      if (registration) {
        await registration.showNotification(payload.title, options);
        return true;
      }
    } catch {
      // Fall back to direct Notification constructor below
    }
  }

  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon: '/icon-192x192.png',
      tag: payload.tag || 'calflow-water-reminder',
    });
    n.onclick = () => {
      window.focus();
      if (payload.url && window.location.pathname !== payload.url) {
        window.location.href = payload.url;
      }
    };
    return true;
  } catch {
    return false;
  }
}

export const showLocalWaterNotification = showLocalNotification;

export function readCachedNotificationPrefs(userId?: string | null): NotificationPreferences | null {
  try {
    const raw = localStorage.getItem(scopedKey(PREFS_CACHE_PREFIX, userId));
    if (!raw) return null;
    return {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(JSON.parse(raw) as Partial<NotificationPreferences>),
    };
  } catch {
    return null;
  }
}

export function writeCachedNotificationPrefs(
  prefs: NotificationPreferences,
  userId?: string | null,
): void {
  try {
    localStorage.setItem(scopedKey(PREFS_CACHE_PREFIX, userId), JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function readCachedNotificationSnapshot(
  userId?: string | null,
): NotificationPreferencesResponse | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(scopedKey(SNAPSHOT_CACHE_PREFIX, userId));
    if (!raw) return null;
    return {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(JSON.parse(raw) as NotificationPreferencesResponse),
    };
  } catch {
    return null;
  }
}

export function writeCachedNotificationSnapshot(
  snapshot: NotificationPreferencesResponse,
  userId?: string | null,
): void {
  if (!userId) return;
  try {
    localStorage.setItem(scopedKey(SNAPSHOT_CACHE_PREFIX, userId), JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

export function getLastWaterRemindedMs(userId?: string | null): number {
  try {
    const val = Number(localStorage.getItem(scopedKey(LAST_REMINDED_PREFIX, userId)) || 0);
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function setLastWaterRemindedMs(ms: number, userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey(LAST_REMINDED_PREFIX, userId), String(ms));
  } catch {
    // ignore
  }
}

export function getLastWaterLogMs(userId?: string | null): number {
  try {
    const val = Number(localStorage.getItem(scopedKey(LAST_WATER_LOG_PREFIX, userId)) || 0);
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function recordWaterActivityMs(ms: number = Date.now(), userId?: string | null): void {
  try {
    localStorage.setItem(scopedKey(LAST_WATER_LOG_PREFIX, userId), String(ms));
    window.dispatchEvent(new CustomEvent(WATER_LOGGED_EVENT, { detail: { timestamp: ms } }));
  } catch {
    // ignore
  }
}

export function getLastMealRemindedDate(
  slot: MealReminderSlot,
  userId?: string | null,
): string | null {
  try {
    return localStorage.getItem(scopedKey(`${LAST_MEAL_DATE_PREFIX}:${slot}`, userId)) || null;
  } catch {
    return null;
  }
}

export function setLastMealRemindedDate(
  slot: MealReminderSlot,
  dateStr: string,
  userId?: string | null,
): void {
  try {
    localStorage.setItem(scopedKey(`${LAST_MEAL_DATE_PREFIX}:${slot}`, userId), dateStr);
  } catch {
    // ignore
  }
}
