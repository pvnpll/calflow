import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { NotificationValidationError } from '@/lib/notification-validation';
import { deletePushSubscription, upsertPushSubscription } from '@/lib/services/notifications.service';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const subscription = body?.subscription ?? body;
    const userAgent = body?.userAgent ?? req.headers.get('user-agent');
    const result = await upsertPushSubscription(user.id, subscription, userAgent);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error: any) {
    if (error instanceof NotificationValidationError) {
      const migrationPending = String(error.message).includes('006_notifications.sql');
      return NextResponse.json(
        { error: error.message, migrationPending },
        { status: migrationPending ? 503 : 400 },
      );
    }
    console.error('[POST /api/notifications/subscribe]', error);
    return NextResponse.json({ error: error?.message || 'Failed to save push subscription' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const result = await deletePushSubscription(user.id, body?.endpoint);
    return NextResponse.json({ ok: true, ...result });
  } catch (error: any) {
    if (error instanceof NotificationValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[DELETE /api/notifications/subscribe]', error);
    return NextResponse.json({ error: error?.message || 'Failed to remove push subscription' }, { status: 500 });
  }
}
