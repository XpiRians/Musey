import type { AttachmentKind, Locale } from './domain';

export const ATTACHMENT_RETENTION_DAYS = 30;
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_VOICE_WAVEFORM_BARS = 48;

export const ATTACHMENT_SIZE_LIMITS: Record<AttachmentKind, number> = {
  image: 10 * 1024 * 1024, // 10 MB
  voice: 10 * 1024 * 1024, // 10 MB
  video_note: 15 * 1024 * 1024, // 15 MB (<=60s 1:1 square clip)
  document: 25 * 1024 * 1024, // 25 MB
  video: 50 * 1024 * 1024, // 50 MB
};

export const ALLOWED_ATTACHMENT_MIME_TYPES: Record<
  AttachmentKind,
  readonly string[]
> = {
  image: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/avif',
  ],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  video_note: ['video/webm', 'video/mp4', 'video/quicktime'],
  voice: [
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
  ],
  document: [
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/json',
    'application/zip',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
};

export const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'com',
  'msi',
  'scr',
  'pif',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'cjs',
  'wsf',
  'wsh',
  'ps1',
  'psm1',
  'sh',
  'bash',
  'zsh',
  'dll',
  'sys',
  'drv',
  'hta',
  'html',
  'htm',
  'svg',
  'svgz',
  'jar',
  'apk',
  'app',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'lnk',
  'reg',
]);

export function sanitizeAttachmentFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 200);
  return cleaned || 'file';
}

export function extractFileExtension(fileName: string): string {
  const base = sanitizeAttachmentFileName(fileName);
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function isBlockedAttachmentFile(fileName: string): boolean {
  const ext = extractFileExtension(fileName);
  return ext !== '' && BLOCKED_ATTACHMENT_EXTENSIONS.has(ext);
}

export function normalizeMimeType(rawMime: string): string {
  return rawMime.split(';')[0].trim().toLowerCase();
}

export function isMimeAllowedForKind(
  kind: AttachmentKind,
  rawMime: string,
): boolean {
  const mime = normalizeMimeType(rawMime);
  return ALLOWED_ATTACHMENT_MIME_TYPES[kind].includes(mime);
}

export function inferAttachmentKindFromMime(
  rawMime: string,
): AttachmentKind | null {
  const mime = normalizeMimeType(rawMime);
  if (ALLOWED_ATTACHMENT_MIME_TYPES.image.includes(mime)) return 'image';
  if (ALLOWED_ATTACHMENT_MIME_TYPES.video.includes(mime)) return 'video';
  if (ALLOWED_ATTACHMENT_MIME_TYPES.voice.includes(mime)) return 'voice';
  if (ALLOWED_ATTACHMENT_MIME_TYPES.document.includes(mime)) return 'document';
  return null;
}

export function formatFileSize(bytes: number, locale: Locale = 'en'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return locale === 'ru' ? '0 Б' : '0 B';
  }
  const units =
    locale === 'ru'
      ? ['Б', 'КБ', 'МБ', 'ГБ']
      : ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = idx === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[idx]}`;
}

export function formatDurationMs(durationMs: number | null | undefined): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs < 0) {
    return '0:00';
  }
  const totalSec = Math.max(0, Math.round(durationMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
