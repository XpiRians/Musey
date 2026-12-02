'use client';

import { useState } from 'react';
import { Check, Pause, Play, X } from 'lucide-react';
import { formatDurationMs } from '@/contracts';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import {
  TgContextMenu,
  type TgContextMenuItem,
} from '@/components/common/TgContextMenu';
import {
  setStoredVoiceSpeed,
  VOICE_SPEED_OPTIONS,
  type ActiveVoicePlaybackControl,
} from './VoiceMessagePlayer';

interface GlobalMediaBarProps {
  control: ActiveVoicePlaybackControl;
  onJumpToSource?: () => void;
}

export function GlobalMediaBar({
  control,
  onJumpToSource,
}: GlobalMediaBarProps) {
  const { t } = useI18n();
  const [speedAnchor, setSpeedAnchor] = useState<{ x: number; y: number } | null>(
    null,
  );

  const kindLabel =
    control.kind === 'video_note'
      ? t.chat.videoNoteLabel
      : t.chat.voiceMessageLabel;
  const senderPrefix = control.senderLabel ? `${control.senderLabel} · ` : '';
  const ratio =
    control.durationMs > 0
      ? Math.min(1, Math.max(0, control.currentMs / control.durationMs))
      : 0;

  const speedMenuItems: TgContextMenuItem[] = VOICE_SPEED_OPTIONS.map((rate) => ({
    id: `speed-${rate}`,
    label: `${rate}x`,
    icon: control.speed === rate ? Check : undefined,
    onSelect: () => {
      if (control.setSpeed) {
        control.setSpeed(rate);
      } else {
        setStoredVoiceSpeed(rate);
      }
    },
  }));

  return (
    <div className="tg-header-surface musey-spring-in relative z-20 flex items-center gap-2.5 border-b border-[var(--tg-border)] px-3 py-1.5 sm:px-5">
      <button
        type="button"
        onClick={control.togglePlay}
        aria-label={control.playing ? t.chat.pauseVoice : t.chat.playVoice}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--tg-accent)] text-white shadow-xs transition-transform active:scale-95"
      >
        {control.playing ? (
          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        ) : (
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={onJumpToSource}
            className="min-w-0 truncate text-left font-medium text-[var(--tg-text-primary)] hover:text-[var(--tg-accent)]"
          >
            <span className="font-semibold">{senderPrefix}</span>
            <span className="text-[var(--tg-text-secondary)]">{kindLabel}</span>
          </button>
          <span className="tg-tabular shrink-0 font-mono text-[10px] text-[var(--tg-text-muted)]">
            {formatDurationMs(control.currentMs)} / {formatDurationMs(control.durationMs)}
          </span>
        </div>

        <div
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width > 0) {
              control.seekRatio((e.clientX - rect.left) / rect.width);
            }
          }}
          className="mt-1 h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-[var(--tg-border-strong)]"
        >
          <div
            style={{ transform: `scaleX(${ratio})` }}
            className="h-full w-full origin-left rounded-full bg-[var(--tg-accent)] transition-transform duration-75"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setSpeedAnchor({ x: rect.left - 140, y: rect.bottom + 6 });
        }}
        aria-haspopup="menu"
        aria-expanded={Boolean(speedAnchor)}
        aria-label={formatText(t.chat.playbackSpeedAria, {
          speed: String(control.speed),
        })}
        className="tg-tabular inline-flex h-6 shrink-0 items-center justify-center rounded-full bg-[var(--tg-accent-soft)] px-2 font-mono text-[11px] font-bold text-[var(--tg-accent)] transition-transform hover:opacity-85 active:scale-95"
      >
        {control.speed}x
      </button>

      <button
        type="button"
        onClick={control.close}
        aria-label={t.chat.closePlayerAria}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--tg-text-muted)] hover:bg-[var(--tg-bg-hover)] hover:text-[var(--tg-text-primary)]"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <TgContextMenu
        open={Boolean(speedAnchor)}
        anchor={speedAnchor}
        items={speedMenuItems}
        onClose={() => setSpeedAnchor(null)}
        ariaLabel={formatText(t.chat.playbackSpeedAria, {
          speed: String(control.speed),
        })}
      />
    </div>
  );
}
