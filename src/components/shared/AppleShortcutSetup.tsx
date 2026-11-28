'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Droplets,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

function CopyChip({
  value,
  label,
  masked = false,
}: {
  value: string;
  label: string;
  masked?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(!masked);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap text-foreground">
        {revealed ? value : 'Bearer ••••••••••••••••••••••••••••••••'}
      </code>
      {masked && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={revealed ? `Hide ${label}` : `Show ${label}`}
          onClick={() => setRevealed((r) => !r)}
        >
          {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="xs"
        aria-label={`Copy ${label}`}
        onClick={() => void handleCopy()}
        className="shrink-0 gap-1"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

export function AppleShortcutSetup({ embedded = false }: { embedded?: boolean }) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState('https://cal-flow.vercel.app');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const loadToken = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/shortcuts/token');
      if (res.status === 401) {
        setToken(null);
        return;
      }
      if (!res.ok) throw new Error('Failed to load Shortcut token');
      const data = await res.json();
      setToken(data?.token ?? null);
    } catch {
      setError('Could not load Apple Shortcut token.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadToken();
  }, [loadToken]);

  const handleGenerateOrRotate = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/shortcuts/token', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        throw new Error(data?.error || 'Could not generate Shortcut token');
      }
      setToken(data.token);
    } catch (err: any) {
      setError(err?.message || 'Could not generate Shortcut token.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/shortcuts/token', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not revoke token');
      setToken(null);
    } catch {
      setError('Could not revoke Shortcut token.');
    } finally {
      setBusy(false);
    }
  };

  const endpointUrl = `${origin}/api/shortcuts/water`;
  const authHeaderValue = token ? `Bearer ${token}` : '';

  const content = (
    <div className="space-y-4">
      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">Personal Shortcut Token</span>
          </div>
          {!loading && (
            token ? (
              <Badge
                variant="outline"
                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              >
                Active
              </Badge>
            ) : (
              <Badge variant="secondary">Not generated</Badge>
            )
          )}
        </div>

        {loading ? (
          <Skeleton className="h-9 w-full rounded-lg" />
        ) : token ? (
          <div className="space-y-2.5">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Authorization header value</p>
              <CopyChip value={authHeaderValue} label="Authorization header" masked />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleGenerateOrRotate()}
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Rotate token
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void handleRevoke()}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Revoke
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Keep this token private — anyone with it can log water to your account. Rotating immediately invalidates the old one.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-muted-foreground">
              Create a long-lived private token for your iPhone&apos;s Apple Shortcuts app so you can log water in one tap or via Siri.
            </p>
            <Button type="button" size="sm" disabled={busy} onClick={() => void handleGenerateOrRotate()}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              Generate Shortcut Token
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-xl border bg-muted/20 p-4 text-sm">
        <div className="flex items-center gap-2 font-semibold">
          <Droplets className="h-4 w-4 text-blue-500" />
          <span>iPhone Shortcuts Recipe (2 min setup)</span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Endpoint URL</p>
          <CopyChip value={endpointUrl} label="Endpoint URL" />
        </div>

        <ol className="list-decimal space-y-2 pl-5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Open the <strong className="text-foreground">Shortcuts</strong> app on your iPhone and tap{' '}
            <strong className="text-foreground">+</strong> to create a new shortcut (name it{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">Log water</code> so Siri works automatically).
          </li>
          <li>
            Add action <strong className="text-foreground">Get Contents of URL</strong> and paste the{' '}
            <strong className="text-foreground">Endpoint URL</strong> above.
          </li>
          <li>
            Tap the arrow (<strong className="text-foreground">&gt;</strong>) to expand options and set{' '}
            <strong className="text-foreground">Method</strong> to <code className="rounded bg-muted px-1 py-0.5 text-foreground">POST</code>.
          </li>
          <li>
            Under <strong className="text-foreground">Headers</strong>, add key{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">Authorization</code> and paste your{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">Bearer ...</code> header value above.
          </li>
          <li>
            Under <strong className="text-foreground">Request Body</strong> (<strong className="text-foreground">JSON</strong>), add a{' '}
            <strong className="text-foreground">Number</strong> field named{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">amount_ml</code> with value{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">250</code> (or choose <strong className="text-foreground">Ask Each Time</strong>).
          </li>
          <li>
            <span className="italic">(Optional feedback)</span> Add <strong className="text-foreground">Get Dictionary Value</strong> for key{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-foreground">message</code>, then <strong className="text-foreground">Show Notification</strong> so your iPhone displays your updated daily water progress.
          </li>
          <li>
            <span className="italic">(Optional 1-tap trigger)</span> Add it to your <strong className="text-foreground">Home Screen</strong>, <strong className="text-foreground">Action Button</strong>, <strong className="text-foreground">Back Tap</strong> (Settings → Accessibility → Touch → Back Tap), or say <strong className="text-foreground">&ldquo;Hey Siri, Log water&rdquo;</strong>.
          </li>
        </ol>
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-primary/10 p-2">
            <Smartphone className="h-4 w-4 text-primary" />
          </span>
          <div>
            <CardTitle className="text-base">Apple Shortcut (iOS)</CardTitle>
            <CardDescription className="text-xs">
              Log water in one tap from Siri, Action Button, Back Tap, or your Home Screen
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}
