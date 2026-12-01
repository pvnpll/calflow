import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isMealReminderSlot } from '@/lib/notification-validation';
import {
  acknowledgeMealReminder,
  acknowledgeWaterReminder,
} from '@/lib/services/notifications.service';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    if (body && typeof body === 'object' && body.type === 'meal') {
      if (!isMealReminderSlot(body.slot)) {
        return NextResponse.json(
          { error: 'slot must be breakfast, lunch, or dinner' },
          { status: 400 },
        );
      }
      const remindedDate = await acknowledgeMealReminder(
        user.id,
        body.slot,
        typeof body.date === 'string' ? body.date : undefined,
      );
      return NextResponse.json({ ok: true, slot: body.slot, remindedDate });
    }

    const lastWaterRemindedAt = await acknowledgeWaterReminder(user.id);
    return NextResponse.json({ ok: true, lastWaterRemindedAt });
  } catch (error: any) {
    console.error('[POST /api/notifications/ack]', error);
    return NextResponse.json({ error: error?.message || 'Failed to acknowledge reminder' }, { status: 500 });
  }
}
