'use client';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isOnline?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
};

const DOT_SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-2 w-2',
  sm: 'h-2.5 w-2.5',
  md: 'h-3 w-3',
  lg: 'h-3.5 w-3.5',
};

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'MU';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function UserAvatar({
  name,
  avatarUrl,
  size = 'md',
  isOnline = false,
  className = '',
}: UserAvatarProps) {
  const sizeClass = SIZE_CLASSES[size];
  const dotSizeClass = DOT_SIZE_CLASSES[size];

  const visual = avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={avatarUrl}
      alt={name}
      className={`${sizeClass} aspect-square shrink-0 rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-bg-elevated)] object-cover ${className}`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--musey-border-strong)] bg-[var(--musey-accent-soft)] font-mono font-semibold text-[var(--musey-accent)] ${className}`}
    >
      {getInitials(name)}
    </span>
  );

  if (!isOnline) {
    return visual;
  }

  return (
    <span className="relative inline-flex shrink-0">
      {visual}
      <span
        aria-hidden="true"
        className={`${dotSizeClass} absolute right-0 bottom-0 rounded-full border-2 border-[var(--musey-bg-surface)] bg-[var(--musey-teal)]`}
      />
    </span>
  );
}
