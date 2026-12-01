import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';
import { resolveServerLocale } from '@/i18n/locale.server';
import { MuseyLogo } from '@/components/brand/MuseyLogo';

export const dynamic = 'force-dynamic';

export default async function PrivacyPolicyPage() {
  const locale = await resolveServerLocale();
  const isRu = locale === 'ru';

  return (
    <div className="musey-theme-transition min-h-[100dvh] bg-[var(--musey-bg-canvas)] px-4 py-8 text-[var(--musey-text-primary)] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] px-3 py-2 text-xs font-medium text-[var(--musey-text-secondary)] hover:text-[var(--musey-text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isRu ? 'Назад в Musey' : 'Back to Musey'}</span>
          </Link>
          <div className="inline-flex items-center gap-2">
            <MuseyLogo decorative className="h-7 w-7" />
            <span className="font-mono text-xs font-semibold text-[var(--musey-text-muted)]">
              MUSEY LEGAL
            </span>
          </div>
        </div>

        <article className="space-y-6 rounded-3xl border border-[var(--musey-border)] bg-[var(--musey-bg-surface)] p-6 shadow-sm sm:p-8">
          <header className="space-y-2 border-b border-[var(--musey-border)] pb-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--musey-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--musey-accent)]">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              {isRu ? 'Политика конфиденциальности' : 'Privacy Policy'}
            </span>
            <h1 className="text-2xl font-bold tracking-tight">
              {isRu ? 'Политика конфиденциальности Musey' : 'Musey Privacy Policy'}
            </h1>
            <p className="text-xs text-[var(--musey-text-muted)]">
              {isRu
                ? 'Стартовый шаблон документации сервиса — перед широким публичным запуском рекомендуется проверка профильным юристом.'
                : 'Starter legal template reflecting current technical behavior — review with qualified legal counsel before public commercial launch.'}
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '1. Какие данные хранит Musey' : '1. Data We Store'}
            </h2>
            <p>
              {isRu
                ? 'При регистрации сохраняются адрес электронной почты, хэш пароля (управляется Supabase Auth), уникальный @username, отображаемое имя, опциональный bio, аватар и настройки приватности/уведомлений.'
                : 'When you register, Musey stores your email address, password hash (managed by Supabase Auth), unique @username, display name, optional bio, avatar, and privacy/notification preferences.'}
            </p>
            <p>
              {isRu
                ? 'Адрес электронной почты скрыт от других пользователей при поиске и просмотре публичного профиля.'
                : 'Your email address is never exposed to other users in search results or public profile views.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '2. Сообщения и временное хранение медиа' : '2. Messages & Ephemeral Media'}
            </h2>
            <p>
              {isRu
                ? 'Текстовые сообщения хранятся в PostgreSQL с изоляцией доступа на уровне строк (RLS) — доступ имеют только участники конкретного диалога.'
                : 'Text messages are stored in PostgreSQL protected by Row-Level Security (RLS), accessible only to members of the corresponding conversation.'}
            </p>
            <p>
              {isRu
                ? 'Фото, видео, голосовые сообщения и документы размещаются в приватном бакете Supabase Storage по временной модели: доступ возможен только по краткоживущим подписанным ссылкам. После подтверждения скачивания получателями или истечения 30 дней медиафайл автоматически удаляется из облачного хранилища.'
                : 'Photos, videos, voice notes, and documents are stored in a private Supabase Storage bucket using an ephemeral retention model with short-lived signed URLs. Files are automatically purged after recipient download confirmation (short grace window) or at most 30 days.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '3. Уведомления и журнал сессий' : '3. Notifications & Logs'}
            </h2>
            <p>
              {isRu
                ? 'Web Push подписки (если вы явно включили их в настройках) хранятся только для доставки уведомлений на выбранное устройство. IP-адреса кратковременно используются в памяти сервера для защиты от перебора (rate limiting).'
                : 'Web Push endpoints (when explicitly enabled by you) are stored solely to deliver alerts to your chosen browser. Client IPs are evaluated transiently in memory for abuse and rate-limit protection.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '4. Удаление аккаунта и ваши права' : '4. Account Deletion & Your Rights'}
            </h2>
            <p>
              {isRu
                ? 'Вы можете в любой момент заблокировать нежелательных пользователей или полностью удалить свой аккаунт в разделе Настройки → Аккаунт. При удалении очищаются аватар, вложения, контакты, уведомления и персональные поля профиля.'
                : 'You can block other users or delete your account at any time under Settings → Account. Account deletion purges your avatar, uploaded attachments, contacts, notifications, and personal profile data.'}
            </p>
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--musey-border)] pt-4 text-xs text-[var(--musey-text-muted)]">
            <Link
              href="/legal/terms"
              className="font-medium text-[var(--musey-accent)] hover:underline"
            >
              {isRu ? 'Условия использования →' : 'Terms of Service →'}
            </Link>
            <Link
              href="/auth/login"
              className="hover:text-[var(--musey-text-primary)] hover:underline"
            >
              {isRu ? 'Страница входа' : 'Sign in'}
            </Link>
          </footer>
        </article>
      </div>
    </div>
  );
}
