'use client';

import {
  Bell,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  UserCircle2,
  Users,
} from 'lucide-react';
import { MuseyLogo } from '@/components/brand/MuseyLogo';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { ResolvedColorScheme } from '@/client/theme';
import { formatText } from '@/i18n';
import { useI18n } from '@/i18n/I18nProvider';
import type { NavSection } from './types';

interface NavRailProps {
  activeSection: NavSection;
  hideOnMobile?: boolean;
  onSelectSection: (section: NavSection) => void;
  resolvedTheme: ResolvedColorScheme;
  onToggleTheme: () => void;
  displayName?: string;
  username?: string;
  avatarUrl?: string | null;
  totalUnread?: number;
  unreadNotifications?: number;
}

export function NavRail({
  activeSection,
  hideOnMobile = false,
  onSelectSection,
  resolvedTheme,
  onToggleTheme,
  displayName,
  username,
  avatarUrl,
  totalUnread = 0,
  unreadNotifications = 0,
}: NavRailProps) {
  const { t } = useI18n();

  const desktopItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
  }> = [
    { id: 'chats', label: t.nav.chats, icon: MessageSquare },
    { id: 'contacts', label: t.nav.contacts, icon: Users },
    { id: 'notifications', label: t.nav.alerts, icon: Bell },
    { id: 'profile', label: t.nav.profile, icon: UserCircle2 },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const mobileItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
  }> = [
    { id: 'contacts', label: t.nav.contacts, icon: Users },
    { id: 'chats', label: t.nav.chats, icon: MessageSquare },
    { id: 'profile', label: t.nav.profile, icon: UserCircle2 },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const themeActionLabel =
    resolvedTheme === 'dark' ? t.common.switchToLight : t.common.switchToDark;

  return (
    <nav
      aria-label={t.nav.primaryNavAria}
      className={`musey-glass musey-theme-transition fixed inset-x-3 bottom-3 z-30 flex min-h-16 items-center justify-around rounded-3xl border border-[var(--musey-border-strong)] px-2 pb-safe shadow-2xl md:static md:inset-x-auto md:bottom-auto md:h-full md:w-[74px] md:shrink-0 md:flex-col md:justify-between md:rounded-none md:border-t-0 md:border-r md:border-b-0 md:border-l-0 md:px-0 md:py-4 md:shadow-none ${
        hideOnMobile ? 'hidden md:flex' : 'flex'
      }`}
    >
      <div className="hidden md:flex md:flex-col md:items-center md:gap-4">
        <button
          type="button"
          onClick={() => onSelectSection('chats')}
          aria-label={t.nav.homeAria}
          className="inline-flex h-11 w-11 items-center justify-center rounded-2xl transition-transform hover:scale-[1.04] active:scale-[0.96]"
        >
          <MuseyLogo decorative className="h-10 w-10" />
        </button>
      </div>

      <ul className="flex w-full items-center justify-around gap-1 py-1 md:hidden">
        {mobileItems.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          return (
            <li key={id} className="flex flex-1 justify-center">
              <button
                type="button"
                onClick={() => onSelectSection(id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={label}
                className={`relative flex min-h-11 w-full max-w-[84px] flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1 text-[11px] font-semibold transition-all duration-200 active:scale-95 ${
                  isActive
                    ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)] ring-1 ring-white/15'
                    : 'text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]'
                }`}
              >
                {id === 'profile' ? (
                  <UserAvatar
                    name={displayName || username || 'MU'}
                    avatarUrl={avatarUrl}
                    size="xs"
                  />
                ) : (
                  <Icon className="h-5 w-5" aria-hidden="true" />
                )}
                {id === 'chats' && totalUnread > 0 ? (
                  <span
                    aria-label={formatText(t.chat.unreadAria, {
                      count: totalUnread,
                    })}
                    className="absolute top-0.5 right-3 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--musey-accent)] px-1 font-mono text-[10px] font-bold text-white shadow"
                  >
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                ) : null}
                <span className="truncate leading-none">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <ul className="hidden md:flex md:w-full md:flex-col md:items-center md:gap-2">
        {desktopItems.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          return (
            <li key={id} className="flex w-full justify-center">
              <button
                type="button"
                onClick={() => onSelectSection(id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={label}
                title={label}
                className={`group relative flex h-12 w-12 items-center justify-center rounded-2xl transition-all duration-200 active:scale-95 ${
                  isActive
                    ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)] ring-1 ring-white/15 shadow-sm'
                    : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {id === 'chats' && totalUnread > 0 ? (
                  <span
                    aria-label={formatText(t.chat.unreadAria, {
                      count: totalUnread,
                    })}
                    className="absolute top-1.5 right-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--musey-accent)] px-1 font-mono text-[10px] font-bold text-white"
                  >
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                ) : null}
                {id === 'notifications' && unreadNotifications > 0 ? (
                  <span
                    aria-label={formatText(t.notifications.unreadCountLabel, {
                      count: unreadNotifications,
                    })}
                    className="absolute top-1.5 right-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--musey-teal)] px-1 font-mono text-[10px] font-bold text-slate-950"
                  >
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                ) : null}
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-[var(--musey-accent)]"
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="hidden md:flex md:flex-col md:items-center md:gap-3">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={themeActionLabel}
          className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:border-[var(--musey-border-strong)] hover:text-[var(--musey-text-primary)]"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('profile')}
          aria-label={
            username
              ? formatText(t.nav.accountSettingsFor, { username })
              : t.nav.profile
          }
          className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-transform hover:scale-105 hover:ring-2 hover:ring-[var(--musey-accent)]"
        >
          <UserAvatar
            name={displayName || username || 'MU'}
            avatarUrl={avatarUrl}
            size="sm"
          />
        </button>
      </div>
    </nav>
  );
}
