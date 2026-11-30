'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { PlusSquare, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  PWA_INSTALL_DEFAULT_DELAY_MS,
  PWA_INSTALL_REQUEST_EVENT,
  PWA_INSTALL_STORAGE_KEYS,
  type PwaPlatformInfo,
  detectPwaPlatform,
  hasDashboardBottomNav,
  isRouteHiddenForPwaInstall,
  readBrowserPwaEnvironment,
  shouldSchedulePwaInstallPrompt,
} from '@/lib/pwa-install';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type NavigatorWithInstall = Navigator & {
  install?: () => Promise<void>;
};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function IosShareChip() {
  return (
    <span className="mx-1 inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 text-xs font-medium text-foreground align-baseline">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-3.5"
      >
        <path d="M12 3v12" />
        <path d="m8 7 4-4 4 4" />
        <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
      </svg>
      Share
    </span>
  );
}

function browserToolbarLabel(platform: PwaPlatformInfo | null): string {
  switch (platform?.iosBrowser) {
    case 'chrome':
      return "Chrome's address bar";
    case 'edge':
      return "Edge's toolbar";
    case 'firefox':
      return "Firefox's toolbar";
    default:
      return "Safari's toolbar";
  }
}

export function PwaInstallPrompt() {
  const pathname = usePathname();
  const sheetTitleId = useId();

  const [bannerVisible, setBannerVisible] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [platform, setPlatform] = useState<PwaPlatformInfo | null>(null);

  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const timerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const platformRef = useRef<PwaPlatformInfo | null>(null);

  const clearScheduledTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const recordDismissed = useCallback(() => {
    writeStorage(PWA_INSTALL_STORAGE_KEYS.dismissedAt, String(Date.now()));
  }, []);

  const recordCompleted = useCallback(() => {
    writeStorage(PWA_INSTALL_STORAGE_KEYS.completed, 'true');
  }, []);

  const dismissBanner = useCallback(() => {
    clearScheduledTimer();
    recordDismissed();
    setBannerVisible(false);
  }, [clearScheduledTimer, recordDismissed]);

  const supportsWebInstallApi = useCallback((): boolean => {
    if (typeof Navigator === 'undefined') return false;
    return typeof (Navigator.prototype as NavigatorWithInstall).install === 'function';
  }, []);

  const scheduleBanner = useCallback(
    (delayMs: number, ignoreCooldown = false) => {
      clearScheduledTimer();
      const detected = platformRef.current ?? detectPwaPlatform(readBrowserPwaEnvironment());
      platformRef.current = detected;
      setPlatform(detected);

      const hasNativePrompt =
        Boolean(deferredPromptRef.current) || supportsWebInstallApi();

      const eligible = shouldSchedulePwaInstallPrompt({
        platform: detected,
        hasNativePrompt,
        completedValue: readStorage(PWA_INSTALL_STORAGE_KEYS.completed),
        dismissedAtRaw: readStorage(PWA_INSTALL_STORAGE_KEYS.dismissedAt),
        nowMs: Date.now(),
        pathname,
        ignoreCooldown,
      });

      if (!eligible) return;

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (!isRouteHiddenForPwaInstall(pathname)) {
          setBannerVisible(true);
        }
      }, delayMs);
    },
    [clearScheduledTimer, pathname, supportsWebInstallApi],
  );

  // Hide promptly when navigating into routes like /chat or /onboarding.
  useEffect(() => {
    if (isRouteHiddenForPwaInstall(pathname)) {
      clearScheduledTimer();
      setBannerVisible(false);
    } else if (!bannerVisible) {
      scheduleBanner(PWA_INSTALL_DEFAULT_DELAY_MS);
    }
  }, [bannerVisible, clearScheduledTimer, pathname, scheduleBanner]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const detected = detectPwaPlatform(readBrowserPwaEnvironment());
    platformRef.current = detected;
    setPlatform(detected);

    if (detected.isStandalone) {
      recordCompleted();
      return;
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      scheduleBanner(PWA_INSTALL_DEFAULT_DELAY_MS);
    };

    const onAppInstalled = () => {
      deferredPromptRef.current = null;
      clearScheduledTimer();
      recordCompleted();
      setBannerVisible(false);
    };

    const onExplicitRequest = (event: Event) => {
      const custom = event as CustomEvent<{ delayMs?: number }>;
      const requestedDelay =
        typeof custom.detail?.delayMs === 'number' && custom.detail.delayMs >= 0
          ? custom.detail.delayMs
          : 0;
      scheduleBanner(requestedDelay, true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener(PWA_INSTALL_REQUEST_EVENT, onExplicitRequest);

    return () => {
      clearScheduledTimer();
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener(PWA_INSTALL_REQUEST_EVENT, onExplicitRequest);
    };
  }, [clearScheduledTimer, recordCompleted, scheduleBanner]);

  // Fallback light dismiss on backdrop click for browsers without <dialog closedby> (e.g. Safari/iOS).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === 'undefined') return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      if (!dialog.open) return;
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dialog.open) return;
      if (pressedOutside && isOutside(e)) {
        dialog.close('backdrop');
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handleAddClick = async () => {
    if (installing) return;

    const currentPlatform = platformRef.current ?? platform;

    if (supportsWebInstallApi()) {
      setInstalling(true);
      try {
        await (navigator as NavigatorWithInstall).install?.();
        recordCompleted();
        setBannerVisible(false);
      } catch (error) {
        if ((error as { name?: string })?.name !== 'AbortError') {
          console.error('Web install failed:', error);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (deferredPromptRef.current) {
      const promptEvent = deferredPromptRef.current;
      // Discard single-use prompt before awaiting user choice.
      deferredPromptRef.current = null;
      setInstalling(true);
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          recordCompleted();
          setBannerVisible(false);
        } else {
          dismissBanner();
        }
      } catch {
        dismissBanner();
      } finally {
        setInstalling(false);
      }
      return;
    }

    if (currentPlatform?.isIos) {
      setBannerVisible(false);
      dialogRef.current?.showModal();
    }
  };

  const handleDialogClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    recordDismissed();
    setBannerVisible(false);
  };

  const sitsAboveBottomNav = hasDashboardBottomNav(pathname);

  return (
    <>
      {bannerVisible && !isRouteHiddenForPwaInstall(pathname) && (
        <aside
          aria-label="Install CalFlow app"
          className={`fixed inset-x-3 z-50 mx-auto max-w-md md:left-auto md:right-4 md:w-full md:max-w-sm ${
            sitsAboveBottomNav
              ? 'bottom-[calc(4rem+env(safe-area-inset-bottom,0px)+12px)] md:bottom-[calc(env(safe-area-inset-bottom,0px)+12px)]'
              : 'bottom-[calc(env(safe-area-inset-bottom,0px)+12px)]'
          }`}
        >
          <div className="flex items-center gap-3 rounded-xl bg-card/95 p-3 text-card-foreground shadow-lg ring-1 ring-foreground/10 backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-300">
            <Image
              src="/icon-192x192.png"
              alt="CalFlow icon"
              width={40}
              height={40}
              className="size-10 shrink-0 rounded-lg ring-1 ring-border object-cover"
            />

            <div className="min-w-0 flex-1">
              <p className="truncate font-heading text-sm font-medium leading-snug">
                Add CalFlow to your phone
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Quick launch &amp; water reminders
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                aria-disabled={installing ? 'true' : undefined}
                onClick={() => void handleAddClick()}
              >
                Add
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Not now"
                onClick={dismissBanner}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>
        </aside>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={sheetTitleId}
        onClose={handleDialogClose}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="inset-x-0 bottom-0 top-auto mx-auto my-0 w-full max-w-md border-0 bg-transparent p-0 text-popover-foreground backdrop:bg-black/20 backdrop:backdrop-blur-xs dark:backdrop:bg-black/50 open:animate-in open:fade-in open:slide-in-from-bottom-6 open:duration-200"
      >
        <div className="rounded-t-2xl bg-popover p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] text-popover-foreground shadow-xl ring-1 ring-foreground/10">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-muted-foreground/25" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <Image
                src="/icon-192x192.png"
                alt=""
                width={40}
                height={40}
                className="size-10 shrink-0 rounded-lg ring-1 ring-border object-cover"
              />
              <div>
                <h1 id={sheetTitleId} className="font-heading text-base font-medium leading-snug">
                  Add CalFlow to Home Screen
                </h1>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Quick launch &amp; water reminder notifications
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close"
              onClick={() => dialogRef.current?.close('close-button')}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </div>

          <ol className="mt-4 space-y-2.5">
            <li className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                1
              </span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                Tap <IosShareChip /> in {browserToolbarLabel(platform)}
              </span>
            </li>

            <li className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                2
              </span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                Choose <strong className="font-medium text-foreground">Add to Home Screen</strong>{' '}
                <PlusSquare className="ml-1 inline-block size-3.5 align-[-2px] text-foreground" />
              </span>
            </li>

            <li className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                3
              </span>
              <span className="text-xs leading-relaxed text-muted-foreground">
                Tap <strong className="font-medium text-foreground">Add</strong> in the top-right corner
              </span>
            </li>
          </ol>

          <Button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close('got-it')}
            className="mt-4 w-full"
          >
            Got it
          </Button>
        </div>
      </dialog>
    </>
  );
}
