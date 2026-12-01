import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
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
      const lastMealRemindedDate = await acknowledgeMealReminder(
        user.id,
        typeof body.date === 'string' ? body.date : undefined,
      );
      return NextResponse.json({ ok: true, lastMealRemindedDate });
    }

    const lastWaterRemindedAt = await acknowledgeWaterReminder(user.id);
    return NextResponse.json({ ok: true, lastWaterRemindedAt });
  } catch (error: any) {
    console.error('[POST /api/notifications/ack]', error);
    return NextResponse.json({ error: error?.message || 'Failed to acknowledge reminder' }, { status: 500 });
  }
}
