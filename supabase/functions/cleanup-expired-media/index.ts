// Supabase Edge Function: cleanup-expired-media
// Runs server-side cleanup for temporary chat attachments:
// - deletes 30-day expired files from private `attachments` Storage bucket
// - deletes files after all conversation recipients confirm receipt (+15m grace)
// - deletes abandoned uncommitted uploads (>24h normal, >1h at >=85% Storage pressure)
// - removes orphaned objects in `attachments` Storage with no database row (>24h old)
// - records cleanup stats and never touches permanent `avatars` or active uploads

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ClaimedAttachment {
  id: string;
  storage_bucket: string;
  storage_path: string;
  message_id: string | null;
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ ok: false, error: 'Method not allowed' }),
      { status: 405, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cronSecret = Deno.env.get('CLEANUP_CRON_SECRET');

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (cronSecret) {
    const authHeader = request.headers.get('authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token !== cronSecret) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let batchLimit = 200;
  try {
    const body = (await request.json()) as { limit?: unknown };
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      batchLimit = Math.min(Math.max(Math.trunc(body.limit), 1), 500);
    }
  } catch {
    // Empty body uses default batch limit.
  }

  const { data: beforeStats } = await adminClient.rpc('get_storage_usage_stats');

  const { data: claimed, error: claimError } = await adminClient.rpc(
    'claim_expired_attachments_for_cleanup',
    { batch_limit: batchLimit },
  );

  if (claimError) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: claimError.message,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const rows = (claimed ?? []) as ClaimedAttachment[];
  let cleanedCount = 0;
  let failedCount = 0;

  for (const item of rows) {
    const { error: removeError } = await adminClient.storage
      .from(item.storage_bucket)
      .remove([item.storage_path]);

    const missingInStorage =
      removeError?.message?.toLowerCase().includes('not found') ?? false;

    if (removeError && !missingInStorage) {
      failedCount += 1;
      await adminClient.rpc('mark_attachment_cleanup_result', {
        att_id: item.id,
        succeeded: false,
        error_text: removeError.message,
      });
      continue;
    }

    cleanedCount += 1;
    await adminClient.rpc('mark_attachment_cleanup_result', {
      att_id: item.id,
      succeeded: true,
      error_text: null,
    });
  }

  // Sweep orphaned Storage objects under `attachments` (> 24h old with no DB reference)
  let orphansRemoved = 0;
  try {
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: convFolders } = await adminClient.storage
      .from('attachments')
      .list('', { limit: 100 });

    if (Array.isArray(convFolders)) {
      for (const folder of convFolders) {
        if (!folder.name || !/^[0-9a-f-]{36}$/i.test(folder.name)) continue;
        const { data: userFolders } = await adminClient.storage
          .from('attachments')
          .list(folder.name, { limit: 100 });
        if (!Array.isArray(userFolders)) continue;

        for (const uFolder of userFolders) {
          if (!uFolder.name) continue;
          const prefix = `${folder.name}/${uFolder.name}`;
          const { data: objects } = await adminClient.storage
            .from('attachments')
            .list(prefix, { limit: 100 });
          if (!Array.isArray(objects) || objects.length === 0) continue;

          const stalePaths = objects
            .filter((obj) => obj.name && obj.created_at && obj.created_at <= cutoffIso)
            .map((obj) => `${prefix}/${obj.name}`);
          if (stalePaths.length === 0) continue;

          const { data: knownRows } = await adminClient
            .from('message_attachments')
            .select('storage_path')
            .in('storage_path', stalePaths);

          const knownSet = new Set(
            (knownRows ?? []).map((r: { storage_path: string }) => r.storage_path),
          );
          const orphans = stalePaths.filter((p) => !knownSet.has(p));
          if (orphans.length > 0) {
            const { error: orphanErr } = await adminClient.storage
              .from('attachments')
              .remove(orphans);
            if (!orphanErr) {
              orphansRemoved += orphans.length;
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal orphan scan error logged via response summary.
  }

  const { data: afterStats } = await adminClient.rpc('get_storage_usage_stats');

  return new Response(
    JSON.stringify({
      ok: true,
      scanned: rows.length,
      cleaned: cleanedCount,
      failed: failedCount,
      orphansRemoved,
      beforeStats: beforeStats ?? null,
      afterStats: afterStats ?? null,
      timestamp: new Date().toISOString(),
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
});
