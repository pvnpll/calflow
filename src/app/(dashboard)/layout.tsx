'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { User } from '@supabase/supabase-js';
import {
  Home,
  UtensilsCrossed,
  Utensils,
  BarChart3,
  MessageSquare,
  User as UserIcon,
  Plug,
  Settings,
  Loader2,
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';

import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { TimezoneSync } from '@/components/shared/TimezoneSync';
import { NotificationManager } from '@/components/shared/NotificationManager';
import { isOnboardingComplete } from '@/lib/onboarding';

const navItems = [
  { name: 'Home', href: '/dashboard', icon: Home },
  { name: 'Meals', href: '/meals', icon: UtensilsCrossed },
  { name: 'Insights', href: '/insights', icon: BarChart3 },
  { name: 'Chat', href: '/chat', icon: MessageSquare },
  { name: 'Connect', href: '/connect', icon: Plug },
  { name: 'Profile', href: '/profile', icon: UserIcon },
  { name: 'Settings', href: '/settings', icon: Settings },
];

// Connect & Settings live inside Profile (and header) on mobile — keep the bottom bar to 5 items.
const mobileNavItems = navItems.filter((item) => item.name !== 'Connect' && item.name !== 'Settings');

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  // New users must finish onboarding (basic info + goal) before seeing the app.
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);

  const getSupabase = useCallback(() => {
    if (!supabaseRef.current) {
      supabaseRef.current = createClient();
    }
    return supabaseRef.current;
  }, []);

  useEffect(() => {
    const supabase = getSupabase();

    // Fetch user for UI display (avatar, email, name in sidebar).
    // The server proxy has already verified authentication for dashboard routes;
    // do NOT redirect to /login here on temporary delay, sleep wake, or network reconnect.
    const fetchUser = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setUser(session.user);
        } else {
          // Fall back to getUser if session hasn't hydrated locally yet
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            setUser(user);
          }
        }
      } catch {
        // Fail quietly on transient network/hydration issues; server proxy handles route protection
      }
    };
    fetchUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (session?.user) {
          setUser(session.user);
        }
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, [getSupabase]);

  useEffect(() => {
    let cancelled = false;
    const checkOnboarding = async () => {
      try {
        const res = await fetch('/api/profile');
        if (res.ok) {
          const profile = await res.json();
          if (!cancelled && !isOnboardingComplete(profile)) {
            router.replace('/onboarding');
            return;
          }
        }
      } catch {
        // fail open: never lock someone out of the app because this check failed
      }
      if (!cancelled) setOnboardingChecked(true);
    };
    checkOnboarding();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="relative flex min-h-[100dvh] bg-muted/20">
      <TimezoneSync />
      <NotificationManager userId={user?.id} />
      {/* Subtle backdrop matching auth pages */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute -top-32 left-1/2 h-72 w-[42rem] -translate-x-1/2 rounded-full bg-primary/[0.07] blur-3xl" />
        <div className="absolute -bottom-40 -left-24 h-80 w-80 rounded-full bg-primary/[0.05] blur-3xl" />
        <div className="absolute -bottom-40 -right-24 h-80 w-80 rounded-full bg-primary/[0.05] blur-3xl" />
      </div>

      {/* Desktop Sidebar */}
      <aside className="sticky top-0 z-10 hidden h-[100dvh] w-64 flex-col border-r bg-background/60 backdrop-blur-md md:flex shrink-0">
        <div className="flex h-16 items-center justify-between border-b px-6">
          <div className="flex items-center gap-2">
            <div className="bg-primary/10 p-1.5 rounded-md">
              <UtensilsCrossed className="h-5 w-5 text-primary" />
            </div>
            <span className="text-xl font-bold tracking-tight">CalFlow</span>
          </div>
          <ThemeToggle />
        </div>
        
        <div className="flex-1 overflow-y-auto py-4">
          <nav className="space-y-1 px-4">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-all active:scale-95 w-full ${
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <item.icon className="h-5 w-5" />
                  {item.name}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="border-t p-4">
          <div className="flex items-center gap-3 px-2">
            <Avatar className="h-9 w-9 shrink-0">
              <AvatarFallback>{user?.email?.charAt(0).toUpperCase() || 'U'}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-1 flex-col">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="truncate text-sm font-medium" title={user?.user_metadata?.full_name || 'User'} />
                  }
                >
                  {user?.user_metadata?.full_name || 'User'}
                </TooltipTrigger>
                <TooltipContent side="top" align="start" className="max-w-none break-all">
                  {user?.user_metadata?.full_name || 'User'}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="truncate text-xs text-muted-foreground" title={user?.email ?? undefined} />
                  }
                >
                  {user?.email}
                </TooltipTrigger>
                <TooltipContent side="top" align="start" className="max-w-none break-all">
                  {user?.email}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
          <div className="mt-3 border-t border-border/40 pt-2 px-2 text-[11px] text-muted-foreground">
            Developed by <a href="https://pvnpll.in" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2 hover:opacity-80">pvnpll</a>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <main className="relative z-10 flex-1 flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 min-w-0">
        <div className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b bg-background/80 px-4 backdrop-blur-md md:hidden">
          <div className="flex items-center gap-2">
            <div className="bg-primary/10 p-1 rounded-md">
              <UtensilsCrossed className="h-5 w-5 text-primary" />
            </div>
            <span className="text-lg font-bold tracking-tight">CalFlow</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                pathname === '/settings'
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'bg-background hover:bg-muted text-foreground'
              }`}
            >
              <Settings className="h-4 w-4" />
            </Link>
            <ThemeToggle />
          </div>
        </div>

        <div className="flex-1 relative flex flex-col">
          <div className={`mx-auto max-w-5xl w-full flex-1 flex flex-col ${pathname === '/chat' ? 'p-0' : 'p-4 md:p-6 lg:p-8'}`}>
            {onboardingChecked ? (
              children
            ) : (
              <div className="flex flex-1 items-center justify-center py-24">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation — Connect lives inside Profile */}
      <nav className="fixed bottom-0 z-50 flex h-[calc(4rem+env(safe-area-inset-bottom))] w-full items-stretch border-t bg-background/80 pb-safe backdrop-blur-md md:hidden">
        {mobileNavItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.name}
              href={item.href}
              // flex-1 + full height: the whole column is the tap target, not just the icon and label.
              className={`flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg transition-all active:scale-95 active:bg-muted/60 ${
                isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <item.icon className={`h-5 w-5 ${isActive ? 'fill-primary/20' : ''}`} />
              <span className="text-[10px] font-medium">{item.name}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
