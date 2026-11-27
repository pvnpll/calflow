import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getActiveGoals } from '@/lib/services/goals.service';
import { getWaterByDate } from '@/lib/services/water.service';
import { getUserToday } from '@/lib/services/user-time';
import { formatWaterReminderNotification } from '@/lib/notification-validation';
import { sendPushToUser } from '@/lib/services/notifications.service';

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const today = await getUserToday(user.id);
    const [consumedMl, goals] = await Promise.all([
      getWaterByDate(user.id, today),
      getActiveGoals(user.id),
    ]);

    const payload = formatWaterReminderNotification({
      consumedMl,
      targetMl: Number(goals?.water_target_ml) || 2500,
    });

    const result = await sendPushToUser(user.id, {
      ...payload,
      title: 'CalFlow Water Reminder Test',
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[POST /api/notifications/test]', error);
    return NextResponse.json({ error: error?.message || 'Failed to send test notification' }, { status: 500 });
  }
}
