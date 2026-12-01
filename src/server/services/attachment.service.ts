import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ATTACHMENT_RETENTION_DAYS,
  ATTACHMENT_SIZE_LIMITS,
  isBlockedAttachmentFile,
  isMimeAllowedForKind,
  normalizeMimeType,
  sanitizeAttachmentFileName,
  type AttachmentAccessDto,
  type AttachmentKind,
  type AttachmentMeta,
  type AttachmentStatus,
  type AttachmentUploadSessionDto,
  type StorageQuotaStatsDto,
} from '@/contracts';

export interface AttachmentRow {
  id: string;
  conversation_id: string;
  message_id: string | null;
  uploader_id: string;
  kind: AttachmentKind;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  waveform: number[] | null;
  status: AttachmentStatus;
  expires_at: string;
  deleted_from_storage_at: string | null;
  created_at: string;
}

const ATTACHMENT_COLUMNS =
  'id, conversation_id, message_id, uploader_id, kind, storage_bucket, storage_path, file_name, mime_type, byte_size, width, height, duration_ms, waveform, status, expires_at, deleted_from_storage_at, created_at';

const MIME_TO_SAFE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/json': 'json',
  'application/zip': 'zip',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
};

function isRowExpired(row: AttachmentRow): boolean {
  if (row.status === 'expired' || row.deleted_from_storage_at !== null) {
    return true;
  }
  const expiresMs = Date.parse(row.expires_at);
  return Number.isFinite(expiresMs) && expiresMs <= Date.now();
}

export function mapAttachmentRow(
  row: AttachmentRow,
  signedUrl: string | null = null,
): AttachmentMeta {
  const expired = isRowExpired(row);
  return {
    id: row.id,
    kind: row.kind,
    fileName: row.file_name,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    width: row.width,
    height: row.height,
    durationMs: row.duration_ms,
    waveform: Array.isArray(row.waveform) ? row.waveform : null,
    status: expired ? 'expired' : row.status,
    expiresAt: row.expires_at,
    deletedFromStorageAt: row.deleted_from_storage_at,
    signedUrl: expired || row.status !== 'ready' ? null : signedUrl,
  };
}

function startsWithBytes(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function isExecutableOrMarkupMagic(bytes: Uint8Array): boolean {
  if (startsWithBytes(bytes, [0x4d, 0x5a])) return true; // MZ PE/EXE
  if (startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46])) return true; // ELF
  if (startsWithBytes(bytes, [0xca, 0xfe, 0xba, 0xbe])) return true; // Mach-O / Java
  const probe = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.slice(0, 64))
    .trimStart()
    .toLowerCase();
  return (
    probe.startsWith('<!doctype html') ||
    probe.startsWith('<html') ||
    probe.startsWith('<script') ||
    probe.startsWith('<svg')
  );
}

function verifyHeaderSignature(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length === 0 || isExecutableOrMarkupMagic(bytes)) {
    return false;
  }

  switch (mimeType) {
    case 'image/jpeg':
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP');
    case 'image/gif':
      return asciiAt(bytes, 0, 'GIF87a') || asciiAt(bytes, 0, 'GIF89a');
    case 'image/avif':
      return asciiAt(bytes, 4, 'ftyp');
    case 'video/mp4':
    case 'video/quicktime':
    case 'audio/mp4':
      return asciiAt(bytes, 4, 'ftyp');
    case 'video/webm':
    case 'audio/webm':
      return startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'audio/ogg':
      return asciiAt(bytes, 0, 'OggS');
    case 'audio/wav':
      return asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WAVE');
    case 'audio/mpeg':
      return (
        asciiAt(bytes, 0, 'ID3') ||
        (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
      );
    case 'application/pdf':
      return asciiAt(bytes, 0, '%PDF-');
    case 'application/zip':
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return (
        startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08])
      );
    case 'application/msword':
    case 'application/vnd.ms-excel':
    case 'application/vnd.ms-powerpoint':
      return startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case 'text/plain':
    case 'text/csv':
    case 'application/json': {
      for (const b of bytes) {
        if (b === 0) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

export async function createAttachmentUploadSession(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  input: {
    kind: AttachmentKind;
    fileName: string;
    mimeType: string;
    byteSize: number;
    width?: number | null;
    height?: number | null;
    durationMs?: number | null;
    waveform?: number[] | null;
  },
): Promise<
  | { ok: true; data: AttachmentUploadSessionDto }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  const safeName = sanitizeAttachmentFileName(input.fileName);
  const normalizedMime = normalizeMimeType(input.mimeType);

  if (isBlockedAttachmentFile(safeName)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Executable or script files cannot be uploaded.',
    };
  }

  if (!isMimeAllowedForKind(input.kind, normalizedMime)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported file type for this attachment category.',
    };
  }

  const sizeLimit = ATTACHMENT_SIZE_LIMITS[input.kind];
  if (input.byteSize <= 0 || input.byteSize > sizeLimit) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: `File exceeds the maximum allowed size (${Math.round(sizeLimit / (1024 * 1024))} MB).`,
    };
  }

  // Enforce Storage quota protection threshold (>=95% temporarily pauses new media uploads while keeping text chat active)
  const quotaRes = await getStorageUsageStats(supabase);
  if (quotaRes.ok && quotaRes.data.thresholdStatus === 'blocked') {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message:
        'Temporary media storage capacity reached (95%+). Text messaging remains available while expired files are cleaned up.',
    };
  }

  const { data: convCheck } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', conversationId)
    .maybeSingle();

  if (!convCheck) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'You are not a member of this conversation.',
    };
  }

  const attachmentId = crypto.randomUUID();
  const safeExt = MIME_TO_SAFE_EXT[normalizedMime] ?? 'bin';
  const objectPath = `${conversationId}/${userId}/${attachmentId}.${safeExt}`;
  const expiresAtIso = new Date(
    Date.now() + ATTACHMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data: insertedRow, error: insertError } = await supabase
    .from('message_attachments')
    .insert({
      id: attachmentId,
      conversation_id: conversationId,
      uploader_id: userId,
      kind: input.kind,
      storage_bucket: 'attachments',
      storage_path: objectPath,
      file_name: safeName,
      mime_type: normalizedMime,
      byte_size: input.byteSize,
      width: input.width ?? null,
      height: input.height ?? null,
      duration_ms: input.durationMs ?? null,
      waveform: input.waveform ?? null,
      status: 'uploading',
      expires_at: expiresAtIso,
    })
    .select(ATTACHMENT_COLUMNS)
    .single();

  if (insertError) {
    if (insertError.code === '42501') {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'You are not authorized to upload files to this conversation.',
      };
    }
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Could not prepare attachment upload. Verify migration 0005 has been applied.',
      details: insertError.message,
    };
  }

  const { data: signedUpload, error: signError } = await supabase.storage
    .from('attachments')
    .createSignedUploadUrl(objectPath);

  if (signError || !signedUpload) {
    await supabase
      .from('message_attachments')
      .delete()
      .eq('id', attachmentId)
      .eq('uploader_id', userId);

    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Could not allocate private storage upload URL. Verify migration 0005.',
      details: signError?.message,
    };
  }

  const mapped = mapAttachmentRow(insertedRow as AttachmentRow, null);

  return {
    ok: true,
    data: {
      attachmentId,
      uploadUrl: signedUpload.signedUrl,
      token: signedUpload.token,
      expiresAt: expiresAtIso,
      attachment: mapped,
    },
  };
}

export async function verifyAndPrepareAttachmentsForSend(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string,
  attachmentIds: string[],
): Promise<
  | { ok: true; rows: AttachmentRow[] }
  | {
      ok: false;
      code: 'FORBIDDEN' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  if (attachmentIds.length === 0) {
    return { ok: true, rows: [] };
  }

  const uniqueIds = Array.from(new Set(attachmentIds));
  const { data, error } = await supabase
    .from('message_attachments')
    .select(ATTACHMENT_COLUMNS)
    .in('id', uniqueIds);

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not verify staged attachments.',
      details: error.message,
    };
  }

  const rows = (data ?? []) as AttachmentRow[];
  if (rows.length !== uniqueIds.length) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'One or more attachments do not exist or are inaccessible.',
    };
  }

  for (const row of rows) {
    if (
      row.conversation_id !== conversationId ||
      row.uploader_id !== userId
    ) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Attachments must belong to the active conversation and sender.',
      };
    }

    if (row.message_id !== null || row.status !== 'uploading') {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Attachment is already attached or in an invalid upload state.',
      };
    }

    const { data: signedRead, error: readSignErr } = await supabase.storage
      .from(row.storage_bucket)
      .createSignedUrl(row.storage_path, 60);

    if (readSignErr || !signedRead?.signedUrl) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: `Uploaded file "${row.file_name}" could not be found in private storage.`,
      };
    }

    try {
      const headRes = await fetch(signedRead.signedUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-63' },
      });

      if (!headRes.ok && headRes.status !== 206) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Uploaded file "${row.file_name}" is missing or unreadable.`,
        };
      }

      const contentRange = headRes.headers.get('content-range');
      const totalMatch = contentRange?.match(/\/(\d+)$/);
      const actualTotalSize = totalMatch
        ? Number.parseInt(totalMatch[1], 10)
        : Number.parseInt(headRes.headers.get('content-length') ?? '0', 10);

      const maxAllowed = ATTACHMENT_SIZE_LIMITS[row.kind];
      if (actualTotalSize <= 0 || actualTotalSize > maxAllowed) {
        await supabase.storage.from(row.storage_bucket).remove([row.storage_path]);
        await supabase
          .from('message_attachments')
          .update({ status: 'failed' })
          .eq('id', row.id);
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Uploaded file "${row.file_name}" exceeds allowed size.`,
        };
      }

      const headerBytes = new Uint8Array(await headRes.arrayBuffer());
      if (!verifyHeaderSignature(headerBytes, row.mime_type)) {
        await supabase.storage.from(row.storage_bucket).remove([row.storage_path]);
        await supabase
          .from('message_attachments')
          .update({ status: 'failed' })
          .eq('id', row.id);
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Uploaded file "${row.file_name}" failed content verification.`,
        };
      }
    } catch {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Could not verify uploaded attachment bytes.',
      };
    }
  }

  return { ok: true, rows };
}

export async function linkAttachmentsToMessage(
  supabase: SupabaseClient,
  attachmentIds: string[],
  messageId: string,
  conversationId: string,
  userId: string,
): Promise<AttachmentMeta[]> {
  if (attachmentIds.length === 0) return [];

  const { data, error } = await supabase
    .from('message_attachments')
    .update({
      message_id: messageId,
      status: 'ready',
    })
    .in('id', attachmentIds)
    .eq('conversation_id', conversationId)
    .eq('uploader_id', userId)
    .select(ATTACHMENT_COLUMNS);

  if (error || !data) {
    return [];
  }

  return hydrateAttachmentRows(supabase, data as AttachmentRow[]);
}

export async function hydrateAttachmentRows(
  supabase: SupabaseClient,
  rows: AttachmentRow[],
): Promise<AttachmentMeta[]> {
  if (rows.length === 0) return [];

  const activeRows = rows.filter(
    (row) => row.status === 'ready' && !isRowExpired(row),
  );
  const paths = activeRows.map((row) => row.storage_path);
  const signedMap = new Map<string, string>();

  if (paths.length > 0) {
    const { data: signedBatch } = await supabase.storage
      .from('attachments')
      .createSignedUrls(paths, 900);

    if (Array.isArray(signedBatch)) {
      for (const entry of signedBatch) {
        if (entry.path && entry.signedUrl) {
          signedMap.set(entry.path, entry.signedUrl);
        }
      }
    }
  }

  return rows.map((row) =>
    mapAttachmentRow(row, signedMap.get(row.storage_path) ?? null),
  );
}

export async function fetchAttachmentsByMessageIds(
  supabase: SupabaseClient,
  messageIds: string[],
): Promise<Map<string, AttachmentMeta[]>> {
  const result = new Map<string, AttachmentMeta[]>();
  if (messageIds.length === 0) return result;

  const { data, error } = await supabase
    .from('message_attachments')
    .select(ATTACHMENT_COLUMNS)
    .in('message_id', messageIds)
    .order('created_at', { ascending: true });

  if (error || !data || data.length === 0) {
    return result;
  }

  const hydrated = await hydrateAttachmentRows(
    supabase,
    data as AttachmentRow[],
  );

  rowsLoop: for (let i = 0; i < data.length; i += 1) {
    const raw = data[i] as AttachmentRow;
    const meta = hydrated[i];
    if (!raw.message_id || !meta) continue rowsLoop;
    const existing = result.get(raw.message_id);
    if (existing) {
      existing.push(meta);
    } else {
      result.set(raw.message_id, [meta]);
    }
  }

  return result;
}

export async function getAttachmentAccessUrl(
  supabase: SupabaseClient,
  attachmentId: string,
  download = false,
): Promise<
  | { ok: true; data: AttachmentAccessDto }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'FORBIDDEN' | 'INTERNAL_ERROR';
      message: string;
      expired?: boolean;
    }
> {
  const { data, error } = await supabase
    .from('message_attachments')
    .select(ATTACHMENT_COLUMNS)
    .eq('id', attachmentId)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not look up attachment metadata.',
    };
  }

  if (!data) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Attachment not found or access denied.',
    };
  }

  const row = data as AttachmentRow;
  if (isRowExpired(row) || row.status !== 'ready') {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Attachment has expired and is no longer stored on the server.',
      expired: true,
    };
  }

  const expiresInSeconds = 300;
  const { data: signed, error: signErr } = await supabase.storage
    .from(row.storage_bucket)
    .createSignedUrl(
      row.storage_path,
      expiresInSeconds,
      download ? { download: row.file_name } : undefined,
    );

  if (signErr || !signed?.signedUrl) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Attachment object is no longer available on storage.',
      expired: true,
    };
  }

  if (download) {
    await confirmAttachmentReceipt(supabase, row.id);
  }

  return {
    ok: true,
    data: {
      attachmentId: row.id,
      signedUrl: signed.signedUrl,
      expiresInSeconds,
      fileName: row.file_name,
      mimeType: row.mime_type,
      expiresAt: row.expires_at,
    },
  };
}

export async function confirmAttachmentReceipt(
  supabase: SupabaseClient,
  attachmentId: string,
): Promise<
  | { ok: true; data: { attachmentId: string; allReceived: boolean } }
  | { ok: false; code: 'FORBIDDEN' | 'INTERNAL_ERROR'; message: string }
> {
  const { data, error } = await supabase.rpc('confirm_attachment_receipt', {
    att_id: attachmentId,
  });

  if (error) {
    if (error.code === '42501') {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Access denied to attachment receipt.',
      };
    }
    // Graceful non-fatal fallback if migration 0006 is not yet applied
    return {
      ok: true,
      data: { attachmentId, allReceived: false },
    };
  }

  const parsed = data as { attachmentId?: string; allReceived?: boolean } | null;
  return {
    ok: true,
    data: {
      attachmentId: parsed?.attachmentId ?? attachmentId,
      allReceived: Boolean(parsed?.allReceived),
    },
  };
}

export async function getStorageUsageStats(
  supabase: SupabaseClient,
  quotaLimitBytes = 536_870_912,
): Promise<
  | { ok: true; data: StorageQuotaStatsDto }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string }
> {
  const { data, error } = await supabase.rpc('get_storage_usage_stats', {
    quota_limit_bytes: quotaLimitBytes,
  });

  if (error || !data) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Storage quota metrics require migration 0006.',
    };
  }

  const raw = data as Partial<StorageQuotaStatsDto>;
  return {
    ok: true,
    data: {
      usedBytes: Number(raw.usedBytes ?? 0),
      attachmentsBytes: Number(raw.attachmentsBytes ?? 0),
      avatarsBytes: Number(raw.avatarsBytes ?? 0),
      quotaBytes: Number(raw.quotaBytes ?? quotaLimitBytes),
      usagePercent: Number(raw.usagePercent ?? 0),
      thresholdStatus: raw.thresholdStatus ?? 'ok',
      activeAttachmentCount: Number(raw.activeAttachmentCount ?? 0),
      expiredAttachmentCount: Number(raw.expiredAttachmentCount ?? 0),
      staleUploadCount: Number(raw.staleUploadCount ?? 0),
    },
  };
}

export async function cancelPendingAttachment(
  supabase: SupabaseClient,
  attachmentId: string,
  userId: string,
): Promise<
  | { ok: true; data: { removed: true; attachmentId: string } }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'FORBIDDEN' | 'INTERNAL_ERROR';
      message: string;
    }
> {
  const { data, error } = await supabase
    .from('message_attachments')
    .select(ATTACHMENT_COLUMNS)
    .eq('id', attachmentId)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not cancel pending attachment.',
    };
  }

  if (!data) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'Pending attachment not found.',
    };
  }

  const row = data as AttachmentRow;
  if (row.uploader_id !== userId || row.message_id !== null) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Only unattached uploads owned by you can be canceled.',
    };
  }

  await supabase.storage.from(row.storage_bucket).remove([row.storage_path]);

  const { error: delError } = await supabase
    .from('message_attachments')
    .delete()
    .eq('id', attachmentId)
    .eq('uploader_id', userId)
    .is('message_id', null);

  if (delError) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not delete pending attachment record.',
    };
  }

  return { ok: true, data: { removed: true, attachmentId } };
}
