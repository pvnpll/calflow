import { createAdminClient } from '@/lib/supabase/server';
import { TABLES } from '@/lib/db-tables';

const SHORTCUT_CLIENT_ID = 'apple-shortcut';
const LONG_LIVED_EXPIRES_AT = '2099-12-31T23:59:59.000Z';

function generateShortcutToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getShortcutToken(userId: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(TABLES.MCP_TOKENS)
    .select('access_token, expires_at')
    .eq('user_id', userId)
    .eq('client_id', SHORTCUT_CLIENT_ID)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (!data?.access_token) return null;
  if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) return null;
  return data.access_token;
}

export async function createOrRotateShortcutToken(userId: string): Promise<string> {
  const supabase = createAdminClient();
  const token = generateShortcutToken();

  // Revoke any previous Apple Shortcut tokens for this user first so only the latest works.
  const { error: delError } = await supabase
    .from(TABLES.MCP_TOKENS)
    .delete()
    .eq('user_id', userId)
    .eq('client_id', SHORTCUT_CLIENT_ID);
  if (delError) throw delError;

  const { error: insError } = await supabase.from(TABLES.MCP_TOKENS).insert({
    access_token: token,
    user_id: userId,
    client_id: SHORTCUT_CLIENT_ID,
    expires_at: LONG_LIVED_EXPIRES_AT,
  });
  if (insError) throw insError;

  return token;
}

export async function revokeShortcutToken(userId: string): Promise<void> {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from(TABLES.MCP_TOKENS)
    .delete()
    .eq('user_id', userId)
    .eq('client_id', SHORTCUT_CLIENT_ID);
  if (error) throw error;
}

export async function authenticateShortcutBearerToken(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 16 || token.length > 256) return null;

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(TABLES.MCP_TOKENS)
    .select('user_id, expires_at')
    .eq('access_token', token)
    .eq('client_id', SHORTCUT_CLIENT_ID)
    .maybeSingle();

  if (error || !data?.user_id) return null;
  if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) return null;
  return data.user_id as string;
}
