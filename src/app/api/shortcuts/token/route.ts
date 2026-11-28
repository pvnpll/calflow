import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  createOrRotateShortcutToken,
  getShortcutToken,
  revokeShortcutToken,
} from '@/lib/services/shortcuts.service';

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const token = await getShortcutToken(user.id);
    return NextResponse.json(
      { token },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: any) {
    console.error('[GET /api/shortcuts/token]', error);
    return NextResponse.json({ error: error?.message || 'Failed to load token' }, { status: 500 });
  }
}

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const token = await createOrRotateShortcutToken(user.id);
    return NextResponse.json(
      { token },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: any) {
    console.error('[POST /api/shortcuts/token]', error);
    return NextResponse.json({ error: error?.message || 'Failed to generate token' }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    await revokeShortcutToken(user.id);
    return NextResponse.json({ ok: true, token: null });
  } catch (error: any) {
    console.error('[DELETE /api/shortcuts/token]', error);
    return NextResponse.json({ error: error?.message || 'Failed to revoke token' }, { status: 500 });
  }
}
