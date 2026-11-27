import { sendNotification, setVapidDetails } from 'web-push';

export interface WebPushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  actions?: Array<{ action: string; title: string }>;
}

export interface StoredPushSubscription {
  id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function getVapidPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function isWebPushConfigured(): boolean {
  const pub = getVapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  return Boolean(pub && priv && priv.length > 0);
}

function configureWebPush(): boolean {
  const pub = getVapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return false;

  const subject =
    process.env.VAPID_SUBJECT?.trim() ||
    'mailto:notifications@calflow.app';

  setVapidDetails(subject, pub, priv);
  return true;
}

export async function sendWebPushNotification(
  subscription: StoredPushSubscription,
  payload: WebPushPayload,
): Promise<{ ok: boolean; gone: boolean; error?: string }> {
  if (!configureWebPush()) {
    return { ok: false, gone: false, error: 'Web Push VAPID keys are not configured' };
  }

  try {
    await sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        tag: payload.tag || 'calflow-water-reminder',
        url: payload.url || '/dashboard',
        actions: payload.actions ?? [
          { action: 'log-water-250', title: '+250 ml' },
          { action: 'open-app', title: 'Open CalFlow' },
        ],
      }),
      { TTL: 1800 },
    );
    return { ok: true, gone: false };
  } catch (err: any) {
    const statusCode = err?.statusCode;
    const gone = statusCode === 404 || statusCode === 410;
    return {
      ok: false,
      gone,
      error: err?.message || 'Push delivery failed',
    };
  }
}
