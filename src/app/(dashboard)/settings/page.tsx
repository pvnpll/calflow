'use client';

import Link from 'next/link';
import { ChevronRight, Palette, Plug, Settings2, UserRound } from 'lucide-react';
import { NotificationSettings } from '@/components/settings/NotificationSettings';
import { AppleShortcutSetup } from '@/components/shared/AppleShortcutSetup';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ProfileProvider } from '@/lib/context/ProfileContext';

export default function SettingsPage() {
  return (
    <ProfileProvider>
      <div className="mx-auto w-full max-w-3xl space-y-6 pb-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Notifications, hydration reminders, and app preferences.
          </p>
        </div>

        <NotificationSettings />

        <AppleShortcutSetup />

        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-primary/10 p-2">
                <Palette className="h-4 w-4 text-primary" />
              </span>
              <div>
                <CardTitle className="text-base">Appearance</CardTitle>
                <CardDescription className="text-xs">
                  Choose how CalFlow looks on this device
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3">
              <div>
                <p className="text-sm font-medium">Light / Dark mode</p>
                <p className="text-xs text-muted-foreground">
                  Toggle between light and dark appearance
                </p>
              </div>
              <ThemeToggle />
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-primary/10 p-2">
                <Settings2 className="h-4 w-4 text-primary" />
              </span>
              <div>
                <CardTitle className="text-base">Account &amp; Profile</CardTitle>
                <CardDescription className="text-xs">
                  Shortcuts to your profile and connected apps
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <Link
              href="/profile"
              className="flex w-full items-center gap-3 rounded-xl border bg-muted/20 px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
            >
              <span className="rounded-full bg-primary/10 p-2">
                <UserRound className="h-4 w-4 text-primary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Profile &amp; Goals</span>
                <span className="block truncate text-xs text-muted-foreground">
                  Personal info, targets &amp; account
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>

            <Link
              href="/connect"
              className="flex w-full items-center gap-3 rounded-xl border bg-muted/20 px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
            >
              <span className="rounded-full bg-primary/10 p-2">
                <Plug className="h-4 w-4 text-primary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Connect</span>
                <span className="block truncate text-xs text-muted-foreground">
                  AI integrations MCP
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </ProfileProvider>
  );
}
