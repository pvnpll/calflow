import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { NotificationValidationError } from '@/lib/notification-validation';
import {
  getNotificationPreferences,
  upsertNotificationPreferences,
} from '@/lib/services/notifications.service';

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const prefs = await getNotificationPreferences(user.id);
    return NextResponse.json(prefs, {
      headers: { 'Cache-Control': 'private, max-age=0, must-revalidate' },
    });
  } catch (error: any) {
    console.error('[GET /api/notifications/preferences]', error);
    return NextResponse.json({ error: error?.message || 'Failed to load preferences' }, { status: 500 });
  }
}

async function handleSave(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const updated = await upsertNotificationPreferences(user.id, body);
    return NextResponse.json(updated);
  } catch (error: any) {
    if (error instanceof NotificationValidationError) {
      const migrationPending = String(error.message).includes('006_notifications.sql');
      return NextResponse.json(
        { error: error.message, migrationPending },
        { status: migrationPending ? 503 : 400 },
      );
    }
    console.error('[SAVE /api/notifications/preferences]', error);
    return NextResponse.json({ error: error?.message || 'Failed to save preferences' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  return handleSave(req);
}

export async function PATCH(req: NextRequest) {
  return handleSave(req);
}
