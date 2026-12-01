import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  dispatchDueMealReminders,
  dispatchDueWaterReminders,
} from '@/lib/services/notifications.service';

function isAuthorized(req: NextRequest): { ok: boolean; configured: boolean } {
  const candidates = [process.env.CRON_SECRET, process.env.CALFLOW_API_SECRET].filter(
    (s): s is string => typeof s === 'string' && s.trim().length >= 16,
  );

  if (candidates.length === 0) {
    return { ok: false, configured: false };
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, configured: true };
  }

  const provided = authHeader.slice('Bearer '.length).trim();
  const providedBuf = Buffer.from(provided, 'utf8');

  for (const secret of candidates) {
    const expectedBuf = Buffer.from(secret.trim(), 'utf8');
    if (providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf)) {
      return { ok: true, configured: true };
    }
  }

  return { ok: false, configured: true };
}

export async function POST(req: NextRequest) {
  const auth = isAuthorized(req);
  if (!auth.configured) {
    return NextResponse.json(
      { error: 'CRON_SECRET or CALFLOW_API_SECRET must be configured' },
      { status: 503 },
    );
  }
  if (!auth.ok) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [waterSummary, mealSummary] = await Promise.all([
      dispatchDueWaterReminders(),
      dispatchDueMealReminders(),
    ]);
    return NextResponse.json({
      ...waterSummary,
      mealReminders: mealSummary,
    });
  } catch (error: any) {
    console.error('[POST /api/notifications/dispatch]', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to dispatch reminders' },
      { status: 500 },
    );
  }
}
