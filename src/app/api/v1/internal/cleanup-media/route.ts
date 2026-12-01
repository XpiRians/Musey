import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getPublicSupabaseConfig } from '@/server/env';
import { apiError, apiOk } from '@/server/http/response';

export const dynamic = 'force-dynamic';

interface ClaimedAttachmentRow {
  id: string;
  storage_bucket: string;
  storage_path: string;
  message_id: string | null;
}

function safeTokenEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicCfg = getPublicSupabaseConfig();

  if (!cronSecret || !serviceKey || !publicCfg) {
    return apiError(
      'NOT_IMPLEMENTED',
      'Server-side media cleanup endpoint requires CRON_SECRET and SUPABASE_SERVICE_ROLE_KEY or deployment via Supabase Edge Function cleanup-expired-media.',
    );
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader.trim())?.[1]?.trim() ?? '';
  if (!bearer || !safeTokenEquals(bearer, cronSecret)) {
    return apiError('UNAUTHORIZED', 'Invalid cleanup authorization token.');
  }

  let batchLimit = 200;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { limit?: unknown };
      if (typeof parsed?.limit === 'number' && Number.isFinite(parsed.limit)) {
        batchLimit = Math.min(Math.max(Math.trunc(parsed.limit), 1), 500);
      }
    }
  } catch {
    return apiError('BAD_REQUEST', 'Request body must be valid JSON.');
  }

  const adminClient = createClient(publicCfg.url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: claimed, error: claimErr } = await adminClient.rpc(
    'claim_expired_attachments_for_cleanup',
    { batch_limit: batchLimit },
  );

  if (claimErr) {
    return apiError('INTERNAL_ERROR', 'Cleanup batch claim failed.', {
      detail: claimErr.message,
    });
  }

  const rows = (claimed ?? []) as ClaimedAttachmentRow[];
  let cleaned = 0;
  let failed = 0;

  for (const row of rows) {
    const { error: removeErr } = await adminClient.storage
      .from(row.storage_bucket)
      .remove([row.storage_path]);

    const missingInStorage =
      removeErr?.message?.toLowerCase().includes('not found') ?? false;

    if (removeErr && !missingInStorage) {
      failed += 1;
      await adminClient.rpc('mark_attachment_cleanup_result', {
        att_id: row.id,
        succeeded: false,
        error_text: removeErr.message,
      });
      continue;
    }

    cleaned += 1;
    await adminClient.rpc('mark_attachment_cleanup_result', {
      att_id: row.id,
      succeeded: true,
      error_text: null,
    });
  }

  return apiOk({
    scanned: rows.length,
    cleaned,
    failed,
    executedAt: new Date().toISOString(),
  });
}
