'use client';

import {
  Bell,
  MessageSquare,
  Moon,
  Settings,
  Sun,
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

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof MessageSquare;
  }> = [
    { id: 'chats', label: t.nav.chats, icon: MessageSquare },
    { id: 'contacts', label: t.nav.contacts, icon: Users },
    { id: 'notifications', label: t.nav.alerts, icon: Bell },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const themeActionLabel =
    resolvedTheme === 'dark' ? t.common.switchToLight : t.common.switchToDark;

  return (
    <nav
      aria-label={t.nav.primaryNavAria}
      className="musey-theme-transition fixed inset-x-0 bottom-0 z-20 flex h-16 items-center justify-around border-t border-[var(--musey-border)] bg-[var(--musey-bg-rail)] px-2 md:static md:h-full md:w-[72px] md:shrink-0 md:flex-col md:justify-between md:border-t-0 md:border-r md:px-0 md:py-4"
    >
      <div className="hidden md:flex md:flex-col md:items-center md:gap-4">
        <button
          type="button"
          onClick={() => onSelectSection('chats')}
          aria-label={t.nav.homeAria}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl transition-transform hover:scale-[1.03] active:scale-[0.98]"
        >
          <MuseyLogo decorative className="h-10 w-10" />
        </button>
      </div>

      <ul className="flex w-full items-center justify-around gap-1 md:flex-col md:gap-2">
        {navItems.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          return (
            <li key={id} className="flex justify-center md:w-full">
              <button
                type="button"
                onClick={() => onSelectSection(id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={label}
                className={`group relative flex h-11 min-w-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[11px] font-medium transition-colors md:h-12 md:w-12 ${
                  isActive
                    ? 'bg-[var(--musey-accent-soft)] text-[var(--musey-accent)]'
                    : 'text-[var(--musey-text-secondary)] hover:bg-[var(--musey-bg-hover)] hover:text-[var(--musey-text-primary)]'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                {id === 'chats' && totalUnread > 0 ? (
                  <span
                    aria-label={formatText(t.chat.unreadAria, {
                      count: totalUnread,
                    })}
                    className="absolute top-1 right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--musey-accent)] px-1 font-mono text-[10px] font-bold text-white md:top-1.5 md:right-2"
                  >
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                ) : null}
                {id === 'notifications' && unreadNotifications > 0 ? (
                  <span
                    aria-label={formatText(t.notifications.unreadCountLabel, {
                      count: unreadNotifications,
                    })}
                    className="absolute top-1 right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--musey-teal)] px-1 font-mono text-[10px] font-bold text-slate-950 md:top-1.5 md:right-2"
                  >
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                ) : null}
                <span className="leading-none md:hidden">{label}</span>
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="hidden md:absolute md:inset-y-2.5 md:left-0 md:block md:w-[3px] md:rounded-r-full md:bg-[var(--musey-accent)]"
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
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] text-[var(--musey-text-secondary)] hover:border-[var(--musey-border-strong)] hover:text-[var(--musey-text-primary)]"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          aria-label={
            username
              ? formatText(t.nav.accountSettingsFor, { username })
              : t.nav.accountSettings
          }
          className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:ring-2 hover:ring-[var(--musey-accent)]"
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
