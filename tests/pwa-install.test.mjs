import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PWA_INSTALL_DISMISS_COOLDOWN_MS,
  detectPwaPlatform,
  hasDashboardBottomNav,
  isPwaDismissCooldownActive,
  isRouteHiddenForPwaInstall,
  shouldSchedulePwaInstallPrompt,
} from '../src/lib/pwa-install.ts';

const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP_MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('PWA Install Platform Detection', () => {
  it('identifies iPhone Safari and iPhone Chrome as mobile iOS browsers', () => {
    const safari = detectPwaPlatform({
      userAgent: IPHONE_SAFARI_UA,
      platform: 'iPhone',
      maxTouchPoints: 5,
      hasTouch: true,
      innerWidth: 390,
      matchMediaStandalone: false,
      navigatorStandalone: false,
    });
    assert.deepStrictEqual(safari, {
      isStandalone: false,
      isMobile: true,
      isIos: true,
      iosBrowser: 'safari',
    });

    const crios = detectPwaPlatform({
      userAgent: IPHONE_CHROME_UA,
      platform: 'iPhone',
      maxTouchPoints: 5,
      hasTouch: true,
      innerWidth: 390,
      matchMediaStandalone: false,
      navigatorStandalone: false,
    });
    assert.strictEqual(crios.isIos, true);
    assert.strictEqual(crios.iosBrowser, 'chrome');
  });

  it('detects iPadOS MacIntel touch devices and standalone displays', () => {
    const ipadStandalone = detectPwaPlatform({
      userAgent: DESKTOP_MAC_UA,
      platform: 'MacIntel',
      maxTouchPoints: 5,
      hasTouch: true,
      innerWidth: 820,
      matchMediaStandalone: false,
      navigatorStandalone: true,
    });
    assert.strictEqual(ipadStandalone.isIos, true);
    assert.strictEqual(ipadStandalone.isMobile, true);
    assert.strictEqual(ipadStandalone.isStandalone, true);
  });

  it('treats standard desktop browsers as non-mobile', () => {
    const desktop = detectPwaPlatform({
      userAgent: DESKTOP_MAC_UA,
      platform: 'MacIntel',
      maxTouchPoints: 0,
      hasTouch: false,
      innerWidth: 1440,
      matchMediaStandalone: false,
      navigatorStandalone: false,
    });
    assert.deepStrictEqual(desktop, {
      isStandalone: false,
      isMobile: false,
      isIos: false,
      iosBrowser: 'safari',
    });
  });
});

describe('PWA Install Prompt Scheduling & Cooldown', () => {
  const iosPlatform = detectPwaPlatform({
    userAgent: IPHONE_SAFARI_UA,
    platform: 'iPhone',
    maxTouchPoints: 5,
    hasTouch: true,
    innerWidth: 390,
    matchMediaStandalone: false,
    navigatorStandalone: false,
  });

  const androidPlatform = detectPwaPlatform({
    userAgent: ANDROID_CHROME_UA,
    platform: 'Linux armv8l',
    maxTouchPoints: 5,
    hasTouch: true,
    innerWidth: 412,
    matchMediaStandalone: false,
    navigatorStandalone: false,
  });

  it('shows on iOS without beforeinstallprompt, and on Android only when native prompt is available', () => {
    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: iosPlatform,
        hasNativePrompt: false,
        completedValue: null,
        dismissedAtRaw: null,
        nowMs: 1_000_000,
        pathname: '/dashboard',
      }),
      true,
    );

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: androidPlatform,
        hasNativePrompt: false,
        completedValue: null,
        dismissedAtRaw: null,
        nowMs: 1_000_000,
        pathname: '/dashboard',
      }),
      false,
    );

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: androidPlatform,
        hasNativePrompt: true,
        completedValue: null,
        dismissedAtRaw: null,
        nowMs: 1_000_000,
        pathname: '/dashboard',
      }),
      true,
    );
  });

  it('suppresses in standalone mode, after completion, on excluded routes, and during 24h cooldown', () => {
    const now = 2_000_000_000;

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: { ...iosPlatform, isStandalone: true },
        hasNativePrompt: true,
        completedValue: null,
        dismissedAtRaw: null,
        nowMs: now,
        pathname: '/dashboard',
      }),
      false,
    );

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: iosPlatform,
        hasNativePrompt: false,
        completedValue: 'true',
        dismissedAtRaw: null,
        nowMs: now,
        pathname: '/dashboard',
      }),
      false,
    );

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: iosPlatform,
        hasNativePrompt: false,
        completedValue: null,
        dismissedAtRaw: String(now - 60_000),
        nowMs: now,
        pathname: '/dashboard',
      }),
      false,
    );

    assert.strictEqual(
      shouldSchedulePwaInstallPrompt({
        platform: iosPlatform,
        hasNativePrompt: false,
        completedValue: null,
        dismissedAtRaw: String(now - PWA_INSTALL_DISMISS_COOLDOWN_MS - 1),
        nowMs: now,
        pathname: '/dashboard',
      }),
      true,
    );

    assert.strictEqual(isPwaDismissCooldownActive('not-a-number', now), false);
    assert.strictEqual(isRouteHiddenForPwaInstall('/chat'), true);
    assert.strictEqual(isRouteHiddenForPwaInstall('/onboarding'), true);
    assert.strictEqual(isRouteHiddenForPwaInstall('/dashboard'), false);
    assert.strictEqual(hasDashboardBottomNav('/dashboard'), true);
    assert.strictEqual(hasDashboardBottomNav('/login'), false);
  });
});
