import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { acknowledgeWaterReminder } from '@/lib/services/notifications.service';

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const lastWaterRemindedAt = await acknowledgeWaterReminder(user.id);
    return NextResponse.json({ ok: true, lastWaterRemindedAt });
  } catch (error: any) {
    console.error('[POST /api/notifications/ack]', error);
    return NextResponse.json({ error: error?.message || 'Failed to acknowledge reminder' }, { status: 500 });
  }
}
