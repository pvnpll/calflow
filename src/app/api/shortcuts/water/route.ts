import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { authenticateShortcutBearerToken } from '@/lib/services/shortcuts.service';
import { getWaterByDate, logWater } from '@/lib/services/water.service';
import { getActiveGoals } from '@/lib/services/goals.service';
import { getUserToday } from '@/lib/services/user-time';
import {
  WaterValidationError,
  formatShortcutWaterResponse,
  parseShortcutWaterPayload,
} from '@/lib/water-validation';

export async function POST(req: NextRequest) {
  try {
    let userId = await authenticateShortcutBearerToken(req);

    // Also allow an authenticated browser session to test the endpoint cleanly.
    if (!userId) {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      userId = user?.id ?? null;
    }

    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized. Provide Authorization: Bearer <your-shortcut-token>.' },
        { status: 401 },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON body. Send { "amount_ml": 250 }.' },
        { status: 400 },
      );
    }

    const { amountMl, date } = parseShortcutWaterPayload(rawBody);
    const targetDate = date || (await getUserToday(userId));

    await logWater(userId, amountMl, targetDate);

    const [todayTotalMl, goals] = await Promise.all([
      getWaterByDate(userId, targetDate),
      getActiveGoals(userId),
    ]);
    const targetMl = Number(goals?.water_target_ml) || 2500;

    return NextResponse.json(
      formatShortcutWaterResponse({
        addedMl: amountMl,
        date: targetDate,
        todayTotalMl,
        targetMl,
      }),
      { status: 201 },
    );
  } catch (error: any) {
    if (error instanceof WaterValidationError || error?.status === 400) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[POST /api/shortcuts/water]', error);
    return NextResponse.json({ error: error?.message || 'Failed to log water' }, { status: 500 });
  }
}
