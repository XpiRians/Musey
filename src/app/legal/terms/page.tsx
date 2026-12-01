import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';
import { resolveServerLocale } from '@/i18n/locale.server';
import { MuseyLogo } from '@/components/brand/MuseyLogo';

export const dynamic = 'force-dynamic';

export default async function TermsOfServicePage() {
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
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              {isRu ? 'Условия использования' : 'Terms of Service'}
            </span>
            <h1 className="text-2xl font-bold tracking-tight">
              {isRu ? 'Условия использования Musey' : 'Musey Terms of Service'}
            </h1>
            <p className="text-xs text-[var(--musey-text-muted)]">
              {isRu
                ? 'Стартовый шаблон правил сервиса — перед массовым коммерческим запуском рекомендуется юридическая проверка.'
                : 'Starter Terms template reflecting actual product limits — have qualified legal counsel review before wide commercial rollout.'}
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '1. Допустимое использование' : '1. Acceptable Use'}
            </h2>
            <p>
              {isRu
                ? 'Musey предназначен для личного общения. Запрещено распространение вредоносных файлов, автоматизированный спам, попытки обхода ограничений доступа (RLS), а также загрузка противоправного контента.'
                : 'Musey is provided for lawful personal communication. You must not distribute malware, send automated spam, probe or bypass access controls, or share unlawful content.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '2. Временное облачное хранилище и квоты' : '2. Ephemeral Media & Quotas'}
            </h2>
            <p>
              {isRu
                ? 'Musey не является постоянным облачным архивом. Медиафайлы (фото, видео, голосовые сообщения и документы) хранятся временно (максимум 30 дней либо меньше при подтверждении получения и приближении к лимиту квоты) и автоматически удаляются без возможности восстановления.'
                : 'Musey is not a permanent cloud backup drive. Media attachments are stored transiently (at most 30 days, or shorter upon recipient download confirmation and high storage utilization) and deleted automatically.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '3. Учётная запись и безопасность' : '3. Account Security'}
            </h2>
            <p>
              {isRu
                ? 'Вы несёте ответственность за сохранность своего пароля и доступ к почте, указанной при регистрации. Для регистрации требуется подтверждение email и соблюдение политики надёжности паролей.'
                : 'You are responsible for safeguarding your credentials and registered email inbox. Email verification and minimum password strength checks apply.'}
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[var(--musey-text-secondary)]">
            <h2 className="text-base font-semibold text-[var(--musey-text-primary)]">
              {isRu ? '4. Прекращение работы аккаунта' : '4. Termination & Account Removal'}
            </h2>
            <p>
              {isRu
                ? 'Вы можете удалить свой аккаунт в любой момент в настройках. Администрация вправе ограничить доступ при нарушениях правил сервиса или злоупотреблении ресурсами.'
                : 'You may delete your account at any time in Settings. Service operators may suspend accounts involved in abuse, spam, or platform attacks.'}
            </p>
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--musey-border)] pt-4 text-xs text-[var(--musey-text-muted)]">
            <Link
              href="/legal/privacy"
              className="font-medium text-[var(--musey-accent)] hover:underline"
            >
              {isRu ? 'Политика конфиденциальности →' : 'Privacy Policy →'}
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
