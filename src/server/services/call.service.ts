import type { SupabaseClient } from '@supabase/supabase-js';
import type { CallSessionDto, CallStatus, PublicUserSummary } from '@/contracts';
import { fetchVisibleProfilesMap } from './privacy.service';

interface CallSessionRow {
  id: string;
  conversation_id: string | null;
  caller_id: string;
  callee_id: string;
  has_video: boolean;
  status: CallStatus;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
  end_reason: string | null;
}

const CALL_COLUMNS =
  'id, conversation_id, caller_id, callee_id, has_video, status, started_at, answered_at, ended_at, ended_by, end_reason';

function mapCallRow(
  row: CallSessionRow,
  profileMap: Map<string, PublicUserSummary>,
): CallSessionDto {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    callerId: row.caller_id,
    calleeId: row.callee_id,
    hasVideo: row.has_video,
    status: row.status,
    startedAt: row.started_at,
    answeredAt: row.answered_at,
    endedAt: row.ended_at,
    endedBy: row.ended_by,
    endReason: row.end_reason,
    callerProfile: profileMap.get(row.caller_id) ?? null,
    calleeProfile: profileMap.get(row.callee_id) ?? null,
  };
}

export async function createCallSession(
  supabase: SupabaseClient,
  callerId: string,
  input: {
    targetUserId: string;
    conversationId?: string | null;
    hasVideo?: boolean;
  },
): Promise<
  | { ok: true; data: CallSessionDto }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  if (callerId === input.targetUserId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Cannot call yourself.',
    };
  }

  const profilesMap = await fetchVisibleProfilesMap(supabase, [
    callerId,
    input.targetUserId,
  ]);
  const targetProfile = profilesMap.get(input.targetUserId);
  if (!targetProfile) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Target user not found.',
    };
  }

  if (targetProfile.canCall === false) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Calls are restricted by the recipient privacy settings.',
    };
  }

  // End any stale ringing/active calls involving this user so button/session never hangs
  await supabase
    .from('call_sessions')
    .update({
      status: 'ended',
      ended_at: new Date().toISOString(),
      ended_by: callerId,
      end_reason: 'superseded',
    })
    .or(`caller_id.eq.${callerId},callee_id.eq.${callerId}`)
    .in('status', ['ringing', 'active']);

  const { data, error } = await supabase
    .from('call_sessions')
    .insert({
      conversation_id: input.conversationId ?? null,
      caller_id: callerId,
      callee_id: input.targetUserId,
      has_video: Boolean(input.hasVideo),
      status: 'ringing',
    })
    .select(CALL_COLUMNS)
    .single();

  if (error) {
    if (error.code === '42501') {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Calls are unavailable due to block or privacy rules.',
      };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not start call. Verify migration 0008 has been applied.',
      details: error.message,
    };
  }

  return {
    ok: true,
    data: mapCallRow(data as CallSessionRow, profilesMap),
  };
}

export async function listActiveOrRecentCalls(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; data: CallSessionDto[] }> {
  const { data, error } = await supabase
    .from('call_sessions')
    .select(CALL_COLUMNS)
    .or(`caller_id.eq.${userId},callee_id.eq.${userId}`)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error || !Array.isArray(data)) {
    return { ok: true, data: [] };
  }

  const rows = data as CallSessionRow[];
  const ids = Array.from(
    new Set(rows.flatMap((r) => [r.caller_id, r.callee_id])),
  );
  const profilesMap = await fetchVisibleProfilesMap(supabase, ids);
  return {
    ok: true,
    data: rows.map((row) => mapCallRow(row, profilesMap)),
  };
}

export async function updateCallSessionStatus(
  supabase: SupabaseClient,
  callId: string,
  userId: string,
  action: 'accept' | 'decline' | 'end' | 'missed' | 'busy',
  endReason?: string,
): Promise<
  | { ok: true; data: CallSessionDto }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
    }
> {
  const { data: existing, error: fetchErr } = await supabase
    .from('call_sessions')
    .select(CALL_COLUMNS)
    .eq('id', callId)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not look up call session.',
    };
  }
  if (!existing) {
    return { ok: false, code: 'NOT_FOUND', message: 'Call not found.' };
  }

  const row = existing as CallSessionRow;
  if (row.caller_id !== userId && row.callee_id !== userId) {
    return { ok: false, code: 'FORBIDDEN', message: 'Access denied.' };
  }

  if (action === 'accept' && row.callee_id !== userId) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Only the recipient can accept this call.',
    };
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {};

  if (action === 'accept') {
    patch.status = 'active';
    patch.answered_at = row.answered_at ?? nowIso;
  } else {
    patch.status =
      action === 'decline'
        ? 'declined'
        : action === 'missed'
          ? 'missed'
          : action === 'busy'
            ? 'busy'
            : 'ended';
    patch.ended_at = row.ended_at ?? nowIso;
    patch.ended_by = userId;
    if (endReason) {
      patch.end_reason = endReason;
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from('call_sessions')
    .update(patch)
    .eq('id', callId)
    .select(CALL_COLUMNS)
    .single();

  if (updateErr || !updated) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not update call status.',
    };
  }

  const updatedRow = updated as CallSessionRow;
  const profilesMap = await fetchVisibleProfilesMap(supabase, [
    updatedRow.caller_id,
    updatedRow.callee_id,
  ]);
  return {
    ok: true,
    data: mapCallRow(updatedRow, profilesMap),
  };
}
