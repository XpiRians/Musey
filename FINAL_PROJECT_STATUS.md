# MUSEY — Финальный отчёт о статусе проекта

Дата фиксации: 2026-12-02  
Проект: `E:\musey` (Next.js App Router · TypeScript · Tailwind CSS · Supabase Auth / Postgres / Realtime / Storage)

---

## 1. Выполненные этапы

| Этап | Название | Статус |
| --- | --- | --- |
| Stage 1 | Базовая оболочка, брендинг, тёмная/светлая тема, адаптивная вёрстка | Завершён |
| Stage 2 | Аутентификация (SSR cookies + Bearer JWT), регистрация с подтверждением email, восстановление пароля, миграция `0001` | Завершён |
| Stage 3 | Локализация RU/EN, профили и аватары, поиск по `@username`, контакты, личные чаты и Realtime, миграции `0002`–`0004` | Завершён |
| Stage 4 | Эфемерные медиавложения (фото, видео, голосовые, документы), круговой редактор аватара, оптимизация медиа под бесплатный Storage, расширенные действия с сообщениями (`Reply`, `Forward`, `Edit`, `Delete`, `Pin`, `Copy`), статусы `Sending / Sent / Delivered / Read`, миграция `0005` + код под `0006` | Код завершён; `0006` ожидает применения в Dashboard |
| Stage 5 | Уведомления (лента + Realtime + звук + opt-in браузерные уведомления + `/sw.js`), блокировка пользователей, удаление аккаунта, усиление rate-limit, `/legal/privacy`, `/legal/terms`, deployment runbook | Код завершён; `0006` ожидает применения в Dashboard |
| Stage 6 | Расширенные профили (галерея фото + public fallback, дата рождения), Telegram-уровень приватности (10 настроек, исключения per-user, превью «глазами пользователя», серверное сокрытие в REST/Realtime/поиске), публичные и приватные группы и каналы, права участников и гранулярные права админов, топики (форум), реакции, `@username`-упоминания, поиск по истории, просмотры постов и комментарии канала, миграция `0007` | Код завершён; `0007` ожидает применения в Dashboard |

---

## 2. Ключевые созданные и изменённые файлы

- **SQL-миграции и Edge Function**:
  - `supabase/migrations/0006_final_messenger_features.sql` (аудит и 4 усиления безопасности: проверка caller в `get_storage_usage_stats` / `claim_expired_attachments_for_cleanup`, `REVOKE ALL FROM PUBLIC, anon` на `is_user_blocked_pair`, `blocker_id = auth.uid()` в `user_blocks_select_own`, `DELETE` на `user_preferences`, `UPDATE` на `push_subscriptions`)
  - `supabase/migrations/0007_profiles_privacy_groups_channels.sql` (`profile_photos`, `profile_privacy_exceptions`, `profile_update_events`, `can_access_profile_setting`, `get_visible_profiles_batch`, расширение `conversations`/`conversation_members` с триггерной защитой от самоповышения ролей, `conversation_bans`, `conversation_invites`, `conversation_topics`, `topic_member_preferences`, `message_reactions`, `channel_post_views`, 10+ `SECURITY DEFINER` RPC, Realtime-публикации)
  - `supabase/functions/cleanup-expired-media/index.ts`, `supabase/README.md`
- **Контракты и валидация**:
  - `src/contracts/domain.ts`, `src/contracts/auth.ts`, `src/server/validation/auth.schemas.ts`, `src/server/http/parse-json.ts`
- **Серверные сервисы и API**:
  - `src/server/services/privacy.service.ts` — `fetchVisibleProfilesMap`, управление фото профиля и исключениями приватности, `getPrivacyPreview`, `touchMyLastSeen`
  - `src/server/services/community.service.ts` — группы, каналы, пагинированный список участников, приглашения, баны/ограничения (`10m`/`1h`/`24h`), передача владения, топики, реакции, просмотры постов канала
  - `src/server/services/messaging.service.ts`, `profile.service.ts`, `discovery.service.ts`, `contact.service.ts`, `block.service.ts`, `notification.service.ts`, `account.service.ts`, `attachment.service.ts`
  - `src/server/services/health.service.ts` (`version: '1.1.0'`, `stage: 6`, `groupsAndChannels: true`), `src/server/services/roadmap.service.ts`
  - Новые маршруты Stage 6: `/api/v1/profiles/photos`, `/api/v1/profiles/photos/[photoId]`, `/api/v1/profiles/presence`, `/api/v1/privacy/exceptions`, `/api/v1/privacy/preview`, `/api/v1/conversations/community`, `/api/v1/conversations/join`, `/api/v1/conversations/[id]/details`, `/api/v1/conversations/[id]/avatar`, `/api/v1/conversations/[id]/leave`, `/api/v1/conversations/[id]/transfer-ownership`, `/api/v1/conversations/[id]/members`, `/api/v1/conversations/[id]/members/[userId]`, `/api/v1/conversations/[id]/bans`, `/api/v1/conversations/[id]/invites`, `/api/v1/conversations/[id]/topics`, `/api/v1/conversations/[id]/topics/[topicId]`, `/api/v1/conversations/[id]/messages/[messageId]/reactions`, `/api/v1/conversations/[id]/views`
- **UI, локализация и документация**:
  - `src/components/messenger/PrivacySettingsTab.tsx`, `CreateCommunityModal.tsx`, `CommunityManageModal.tsx`, `ChannelCommentsModal.tsx`
  - Обновлённые `SettingsWorkspace.tsx`, `UserProfileModal.tsx`, `ConversationSidebar.tsx`, `ChatThreadPanel.tsx`, `MessengerShell.tsx`, `src/client/api-client.ts`, `src/components/messenger/types.ts`
  - `src/i18n/types.ts`, `src/i18n/en.ts`, `src/i18n/ru.ts` (по 556 ключей в `en.ts` и `ru.ts`)
  - `docs/API_CONTRACTS.md`, `docs/DEPLOYMENT_RUNBOOK.md`

---

## 3. SQL-миграции и применение в Supabase

По результатам прямой проверки удалённого проекта Supabase (`lslmeowqhfxdsktmoayd`):
- Миграции **`0001`–`0005` уже применены** (`profiles`, `messages`, `message_attachments`, `notifications`, `push_subscriptions` отвечают `401 permission denied` для `anon` при включённом RLS).
- Миграции **`0006_final_messenger_features.sql` и `0007_profiles_privacy_groups_channels.sql` созданы локально, проверены статическим SQL-аудитом, но ещё НЕ применены на удалённой БД** (таблицы `0007`: `profile_photos`, `profile_privacy_exceptions`, `profile_update_events`, `conversation_bans`, `conversation_invites`, `conversation_topics`, `topic_member_preferences`, `message_reactions`, `channel_post_views` возвращают `404` по REST API; таблицы `0006` также ожидают ручного запуска).
- Критично: миграции `0006` и `0007` не применяются автоматически без вашего подтверждения.

**Порядок применения вручную в Supabase Dashboard (`lslmeowqhfxdsktmoayd` → SQL Editor → New query):**
1. Выполнить целиком `E:\musey\supabase\migrations\0006_final_messenger_features.sql`.
2. Выполнить целиком `E:\musey\supabase\migrations\0007_profiles_privacy_groups_channels.sql`.
Обе миграции написаны идемпотентно (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`).

---

## 4. Реализованные возможности Stage 6 (Профили, Приватность, Группы, Каналы)

- **Профиль и галерея фото**: несколько фото в профиле (`primary`, `gallery`) + отдельное `public_fallback` фото для пользователей, которым скрыт основной аватар; опциональная дата рождения (`birthDate` и скрытие года `birthDateShowYear`) и переключатель `showBioInProfile`; карусель фото в `UserProfileModal.tsx`.
- **Telegram-приватность (10 настроек)**: серверное применение правил `everyone / contacts / nobody` и per-user исключений `always_allow / never_allow` для `avatar`, `bio`, `birth_date`, `last_seen`, `online`, `search`, `first_message`, `group_invite`, `shared_groups`, `profile_posts`; прямой REST `SELECT` по `profiles` ограничен собственной строкой, а обновления профиля транслируются через не-PII таблицу `profile_update_events` + живой превью-симулятор (`GET /api/v1/privacy/preview`). При `onlineVisibility = nobody` клиент не публикует свой presence.
- **Группы и права**: публичные (`@username`) и приватные группы, описание, аватар сообщества (`avatars/conv/<id>/...`), пригласительные ссылки с лимитом использований/сроком действия, пагинированный поиск участников (`hide_members` RLS), муты (`10m`/`1h`/`24h`), баны (`conversation_bans`), передача владения, 7 прав участников и гранулярные права админов с триггерной защитой от самоповышения в PostgreSQL.
- **Форум-топики, реакции, упоминания и поиск**: вкладка топиков в группах (`conversation_topics`, иконка/эмодзи, закрепление, mute per-user, закрытие/открытие, удаление), быстрые emoji-реакции с Realtime-обновлением, подсказки `@username` и сохранение `mentions`, поиск по истории сообщений в треде (`?q=`).
- **Каналы**: публикации от имени канала (без раскрытия автора), read-only для подписчиков, дедуплицированный счётчик уникальных просмотров (`channel_post_views` + `record_channel_post_views`), привязанная группа обсуждений (`linkedDiscussionGroupId`) и окно комментариев к постам (`ChannelCommentsModal.tsx`).

---

## 5. Проверка безопасности

- `verify_final_roadmap.mjs`: **32/32 HTTP-проверок пройдены**:
  - `GET /api/v1/health` (`200`, `version: '1.1.0'`, `groupsAndChannels: true`), `GET /api/v1/roadmap` (`200`, `stage: 6` = `completed`), `/auth/login`, `/legal/privacy`, `/legal/terms`, `/sw.js` (`200`).
  - Все 15 неавторизованных `GET` и 8 неавторизованных `POST` защищённых маршрутов (включая фото профиля, исключения/превью приватности, поиск/создание/вход в сообщества, участников, баны, инвайты, топики, реакции, просмотры) строго вернули **`401 UNAUTHORIZED`**.
  - Поддельный Bearer JWT (`Bearer forged.invalid.token`) отклонён с **`401 UNAUTHORIZED`**, неавторизованный `DELETE /api/v1/account` — **`401`**, запрос с чужим `Origin` (`https://evil.example`) — **`403`** (CSRF).
- Скан 34 клиентских файлов (`src/client/`, `src/components/`, `public/`): **0** утечек `SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_`, `CRON_SECRET` и **0** использований `dangerouslySetInnerHTML`.
- Статический аудит `0006` и `0007`: все функции имеют явный `SET search_path` и `REVOKE ALL FROM PUBLIC, anon` (где неприменимо к триггерам — проверено отдельно), на всех новых таблицах включён RLS без выдачи прав `anon`/`public`.

---

## 6. Результаты финальных проверок (после последних правок)

1. **`verify_i18n_and_sql.mjs`**:
   - RU/EN словарь: `556` ключей в `en.ts`, `556` ключей в `ru.ts`, расхождений `0`.
   - `0006_final_messenger_features.sql`: `11` функций, `11` политик, `badFns: []`, `missingPolicyDrops: []`, `badTables: []`, скобки и `$$`-блоки сбалансированы.
   - `0007_profiles_privacy_groups_channels.sql`: `27` функций, `24` политики, `badFns: []`, `missingPolicyDrops: []`, `badTables: []`, скобки и `$$`-блоки сбалансированы.
2. **`npm.cmd run typecheck`**: **пройден (0 ошибок)**.
3. **`npm.cmd run lint`**: **пройден (0 ошибок, 0 предупреждений)**.
4. **`npm.cmd run build`**: **пройден (Next.js 16.4.6 Turbopack, собрано 64 маршрута, включая `/_not-found` и все новые API Stage 6)**.
5. **`verify_final_roadmap.mjs` по серверу `Запустить Musey.bat` (`http://localhost:3000`)**: **32/32 HTTP-проверок пройдены**.
6. **Браузерная проверка (`1280x800` и `390x844`)**:
   - На `/auth/login`, `/legal/privacy`, `/legal/terms`: **0 ошибок консоли, 0 сетевых ошибок (`>=400`), 0 перезагрузок за 10.5с наблюдения**.
   - Переключение RU ↔ EN и Dark ↔ Light работает; горизонтального переполнения на мобильном `390x844` нет.
7. **Честное ограничение проверки**: сквозное E2E-тестирование новых таблиц и RPC с двумя подтверждёнными аккаунтами поверх `0006` и `0007` (превью приватности, фото профиля, группы/каналы, топики, реакции, просмотры/комментарии) **не выполнялось**, так как `0006` и `0007` ещё не применены в удалённом Supabase.

---

## 7. Что нужно сделать перед запуском в прод

1. Применить `0006_final_messenger_features.sql`, а затем `0007_profiles_privacy_groups_channels.sql` в Supabase Dashboard → SQL Editor.
2. Задеплоить Edge Function `supabase/functions/cleanup-expired-media/index.ts`, настроить `CLEANUP_CRON_SECRET` и расписание `pg_cron`.
3. Настроить production-переменные (`SUPABASE_SERVICE_ROLE_KEY`, URL Configuration в Supabase Auth, SMTP, при необходимости VAPID-ключи) по `docs/DEPLOYMENT_RUNBOOK.md`.
4. Выполнить финальный двусторонний E2E-прогон с двумя реальными аккаунтами после применения `0006` + `0007`.
