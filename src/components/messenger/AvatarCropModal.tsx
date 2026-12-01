'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { ModalDialog } from '@/components/common/ModalDialog';

interface AvatarCropModalProps {
  imageSrc: string | null;
  displayName: string;
  username?: string;
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (croppedFile: File) => Promise<void>;
}

const CROP_VIEWPORT_PX = 256;
const OUTPUT_SIZE_PX = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

interface ImageDims {
  width: number;
  height: number;
}

function clampOffset(
  offsetX: number,
  offsetY: number,
  dims: ImageDims,
  zoom: number,
): { x: number; y: number } {
  const baseScale = Math.max(
    CROP_VIEWPORT_PX / dims.width,
    CROP_VIEWPORT_PX / dims.height,
  );
  const renderedWidth = dims.width * baseScale * zoom;
  const renderedHeight = dims.height * baseScale * zoom;
  const maxOffsetX = Math.max(0, (renderedWidth - CROP_VIEWPORT_PX) / 2);
  const maxOffsetY = Math.max(0, (renderedHeight - CROP_VIEWPORT_PX) / 2);

  return {
    x: Math.min(maxOffsetX, Math.max(-maxOffsetX, offsetX)),
    y: Math.min(maxOffsetY, Math.max(-maxOffsetY, offsetY)),
  };
}

function AvatarCropEditor({
  imageSrc,
  displayName,
  username,
  saving,
  error,
  onCancel,
  onSave,
}: Omit<AvatarCropModalProps, 'imageSrc'> & { imageSrc: string }) {
  const { t } = useI18n();
  const imgRef = useRef<HTMLImageElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [dims, setDims] = useState<ImageDims | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [localError, setLocalError] = useState<string | null>(null);

  const drawCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      targetSize: number,
      currentDims: ImageDims,
      currentZoom: number,
      currentOffset: { x: number; y: number },
    ) => {
      const img = imgRef.current;
      if (!img || !img.complete || currentDims.width <= 0) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = targetSize;
      canvas.height = targetSize;
      ctx.clearRect(0, 0, targetSize, targetSize);

      const ratio = targetSize / CROP_VIEWPORT_PX;
      const baseScale = Math.max(
        CROP_VIEWPORT_PX / currentDims.width,
        CROP_VIEWPORT_PX / currentDims.height,
      );
      const drawW = currentDims.width * baseScale * currentZoom * ratio;
      const drawH = currentDims.height * baseScale * currentZoom * ratio;
      const drawX = targetSize / 2 - drawW / 2 + currentOffset.x * ratio;
      const drawY = targetSize / 2 - drawH / 2 + currentOffset.y * ratio;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    },
    [],
  );

  // Sync live multi-size circular preview canvas whenever crop geometry changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !dims) return;
    drawCanvas(canvas, 128, dims, zoom, offset);
  }, [dims, drawCanvas, offset, zoom]);

  const handleImageLoaded = () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    setDims({ width: img.naturalWidth, height: img.naturalHeight });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    setZoom(nextZoom);
    if (dims) {
      setOffset((prev) => clampOffset(prev.x, prev.y, dims, nextZoom));
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dims || saving) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !dims) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    setOffset(clampOffset(drag.origX + dx, drag.origY + dy, dims, zoom));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      dragStateRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.14 : -0.14;
    applyZoom(zoom + delta);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!dims || saving) return;
    const step = 10;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setOffset((prev) => clampOffset(prev.x - step, prev.y, dims, zoom));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setOffset((prev) => clampOffset(prev.x + step, prev.y, dims, zoom));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOffset((prev) => clampOffset(prev.x, prev.y - step, dims, zoom));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOffset((prev) => clampOffset(prev.x, prev.y + step, dims, zoom));
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      applyZoom(zoom + 0.15);
    } else if (event.key === '-') {
      event.preventDefault();
      applyZoom(zoom - 0.15);
    }
  };

  const handleSaveClick = async () => {
    if (!dims || saving) return;
    setLocalError(null);

    const exportCanvas = document.createElement('canvas');
    drawCanvas(exportCanvas, OUTPUT_SIZE_PX, dims, zoom, offset);

    const createBlob = (type: string, quality?: number) =>
      new Promise<Blob | null>((resolve) => {
        exportCanvas.toBlob((blob) => resolve(blob), type, quality);
      });

    let blob = await createBlob('image/webp', 0.92);
    let ext = 'webp';
    if (!blob || blob.size === 0) {
      blob = await createBlob('image/png');
      ext = 'png';
    }

    if (!blob || blob.size === 0) {
      setLocalError(t.apiErrors.fallback);
      return;
    }

    const croppedFile = new File([blob], `musey-avatar.${ext}`, {
      type: blob.type || (ext === 'webp' ? 'image/webp' : 'image/png'),
    });

    await onSave(croppedFile);
  };

  const baseScale = dims
    ? Math.max(CROP_VIEWPORT_PX / dims.width, CROP_VIEWPORT_PX / dims.height)
    : 1;
  const renderedWidth = dims ? dims.width * baseScale * zoom : CROP_VIEWPORT_PX;
  const renderedHeight = dims ? dims.height * baseScale * zoom : CROP_VIEWPORT_PX;

  const displayedError = localError || error;

  return (
    <div className="space-y-5">
      {displayedError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--musey-danger)] bg-[var(--musey-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--musey-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{displayedError}</span>
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-3">
          <div
            tabIndex={0}
            role="application"
            aria-label={t.settings.avatarCropViewportHint}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            onKeyDown={handleKeyDown}
            style={{ width: CROP_VIEWPORT_PX, height: CROP_VIEWPORT_PX }}
            className="relative cursor-grab touch-none overflow-hidden rounded-2xl border border-[var(--musey-border-strong)] bg-black/85 select-none active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={imageSrc}
              alt={displayName}
              draggable={false}
              onLoad={handleImageLoaded}
              style={
                dims
                  ? {
                      width: renderedWidth,
                      height: renderedHeight,
                      left: CROP_VIEWPORT_PX / 2 - renderedWidth / 2 + offset.x,
                      top: CROP_VIEWPORT_PX / 2 - renderedHeight / 2 + offset.y,
                    }
                  : undefined
              }
              className={`pointer-events-none absolute max-w-none max-h-none ${
                dims ? '' : 'h-full w-full object-cover opacity-0'
              }`}
            />

            {/* Circular cutout mask */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full ring-[999px] ring-black/60"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/85 shadow-inner"
            />
          </div>

          <p className="max-w-[260px] text-center text-[11px] text-[var(--musey-text-muted)]">
            {t.settings.avatarCropViewportHint}
          </p>
        </div>

        <div className="w-full flex-1 space-y-4">
          <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <p className="text-[11px] font-semibold tracking-wide text-[var(--musey-text-muted)] uppercase">
              {t.settings.avatarCropPreviewLabel}
            </p>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-surface)]">
                <canvas
                  ref={previewCanvasRef}
                  className="h-full w-full"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--musey-text-primary)]">
                  {displayName}
                </p>
                {username ? (
                  <p className="truncate font-mono text-xs text-[var(--musey-accent)]">
                    @{username}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-elevated)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--musey-text-primary)]">
                {t.settings.avatarCropZoom} ({zoom.toFixed(1)}x)
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                {t.settings.avatarCropReset}
              </button>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={saving || zoom <= MIN_ZOOM}
                onClick={() => applyZoom(zoom - 0.2)}
                aria-label={t.settings.avatarCropZoom}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-40"
              >
                <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.02}
                value={zoom}
                aria-label={t.settings.avatarCropZoom}
                onChange={(e) => applyZoom(Number.parseFloat(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-[var(--musey-accent)]"
              />

              <button
                type="button"
                disabled={saving || zoom >= MAX_ZOOM}
                onClick={() => applyZoom(zoom + 0.2)}
                aria-label={t.settings.avatarCropZoom}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)] disabled:opacity-40"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--musey-border)] pt-4">
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] px-4 text-xs font-medium text-[var(--musey-text-primary)] hover:bg-[var(--musey-bg-hover)] disabled:opacity-60"
        >
          {t.settings.discardChanges}
        </button>

        <button
          type="button"
          disabled={!dims || saving}
          onClick={() => void handleSaveClick()}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--musey-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--musey-accent-hover)] disabled:opacity-60"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>
            {saving ? t.settings.avatarCropSaving : t.settings.avatarCropSave}
          </span>
        </button>
      </div>
    </div>
  );
}

export function AvatarCropModal({
  imageSrc,
  displayName,
  username,
  saving,
  error,
  onCancel,
  onSave,
}: AvatarCropModalProps) {
  const { t } = useI18n();

  return (
    <ModalDialog
      open={Boolean(imageSrc)}
      onClose={saving ? () => undefined : onCancel}
      title={t.settings.avatarCropTitle}
      subtitle={t.settings.avatarCropDesc}
      closeLabel={t.inspector.close}
    >
      {imageSrc ? (
        <AvatarCropEditor
          key={imageSrc}
          imageSrc={imageSrc}
          displayName={displayName}
          username={username}
          saving={saving}
          error={error}
          onCancel={onCancel}
          onSave={onSave}
        />
      ) : null}
    </ModalDialog>
  );
}
