# MUSEY — Отчёт о состоянии Stage 3

## 1. Область этапа: локализация RU/EN, профили и аватары, поиск пользователей, контакты и личные чаты 1:1 в реальном времени

---

## 2. Реализованная функциональность

### 2.1. Полноценная мультиязычность (`RU` / `EN`)
- Словари [src/i18n/en.ts](file:///e:/musey/src/i18n/en.ts) и [src/i18n/ru.ts](file:///e:/musey/src/i18n/ru.ts) с общей строгой типизацией [src/i18n/types.ts](file:///e:/musey/src/i18n/types.ts) (315 ключей в каждом словаре, паритет 0 расхождений) — перевод охватывает экран входа, регистрации, подтверждения почты, восстановления и сброса пароля, настройки профиля и приватности, навигацию, контакты, поиск пользователей, переписки 1:1, статусы Realtime/Presence/печати, инспектор платформы, модальные окна и серверные коды ошибок (`translateApiError`, включая `INTERNAL_ERROR`).
- Серверное определение языка [src/i18n/locale.server.ts](file:///e:/musey/src/i18n/locale.server.ts): приоритет `preferred_locale` профиля -> cookie `musey-locale` -> заголовок `Accept-Language` -> fallback `en`.
- Клиентский провайдер [src/i18n/I18nProvider.tsx](file:///e:/musey/src/i18n/I18nProvider.tsx): мгновенное переключение RU/EN без перезагрузки страницы, обновление `<html lang>`, `document.title`, cookie `musey-locale` и `localStorage` (с синхронизацией между вкладками), а для авторизованных пользователей — сохранение в `profiles.preferred_locale` через `PATCH /api/v1/profiles/me`.
- В [src/app/layout.tsx](file:///e:/musey/src/app/layout.tsx) шрифт заменён на `Manrope` (`latin`, `cyrillic`) и `JetBrains Mono` (`latin`, `cyrillic`) для корректной кириллической типографики.

### 2.2. Профили, аватары и просмотр чужого профиля
- [src/server/services/profile.service.ts](file:///e:/musey/src/server/services/profile.service.ts): чтение и обновление `display_name`, `@username`, `bio`, `preferred_locale`, а также настроек приватности (`discoverable_by_username`, `avatar_visibility`, `bio_visibility`) с корректным откатом на схему `0002` / `0001` при ошибке `42703`, загрузка и удаление аватара в Supabase Storage (`avatars/<uid>/...`) с проверкой магических байтов (`image/jpeg`, `image/png`, `image/webp`, лимит 2 МБ) и удалением прежнего файла.
- [src/app/api/v1/profiles/me/route.ts](file:///e:/musey/src/app/api/v1/profiles/me/route.ts) (`GET`, `PATCH`) и [src/app/api/v1/profiles/avatar/route.ts](file:///e:/musey/src/app/api/v1/profiles/avatar/route.ts) (`POST`, `DELETE`).
- [src/components/messenger/SettingsWorkspace.tsx](file:///e:/musey/src/components/messenger/SettingsWorkspace.tsx): редактирование имени, `@username` (живая проверка доступности), биографии, переключение RU/EN и темы, загрузка/замена/удаление аватара с индикатором прогресса, отмена несохранённых изменений и реальные персистентные настройки приватности профиля (`discoverable_by_username`, `avatar_visibility`, `bio_visibility`).
- [src/components/messenger/UserProfileModal.tsx](file:///e:/musey/src/components/messenger/UserProfileModal.tsx) и [src/components/common/UserAvatar.tsx](file:///e:/musey/src/components/common/UserAvatar.tsx): просмотр профиля собеседника/пользователя (имя, `@username`, аватар, био, уведомление о скрытии почты, быстрые действия добавления/удаления из контактов и перехода в чат).

### 2.3. Поиск пользователей по `@username` и контакты
- [src/server/services/discovery.service.ts](file:///e:/musey/src/server/services/discovery.service.ts): `searchUsersByUsername` (регистронезависимый частичный поиск через RPC `search_users_by_username`) и `getPublicProfileDetails` (RPC `get_public_profile`). Email пользователей никогда не возвращается.
- [src/app/api/v1/users/search/route.ts](file:///e:/musey/src/app/api/v1/users/search/route.ts) и [src/app/api/v1/users/[id]/route.ts](file:///e:/musey/src/app/api/v1/users/[id]/route.ts): доступны только авторизованным пользователям, ограничены rate limit (IP + user ID), защищены от массового перебора (`pg_trgm` + минимум 2 символа + лимит выборки).
- [src/server/services/contact.service.ts](file:///e:/musey/src/server/services/contact.service.ts) + [src/app/api/v1/contacts/route.ts](file:///e:/musey/src/app/api/v1/contacts/route.ts) + [src/app/api/v1/contacts/[contactUserId]/route.ts](file:///e:/musey/src/app/api/v1/contacts/[contactUserId]/route.ts): добавление, список и удаление постоянных контактов, защищённые RLS (`owner_id = auth.uid()`).
- [src/components/messenger/ContactsWorkspace.tsx](file:///e:/musey/src/components/messenger/ContactsWorkspace.tsx): вкладка контактов, поиск по `@username`, добавление/удаление, открытие профиля и запуск чата 1:1.

### 2.4. Личные чаты 1:1, история и полная синхронизация в реальном времени (Supabase Realtime)
- [src/server/services/messaging.service.ts](file:///e:/musey/src/server/services/messaging.service.ts): `listMyConversations` (сортировка по `last_message_at desc`, счётчик `unreadCount` и `peerLastReadAt` через `get_conversation_sync_state` с откатом на `0`/`null` до наката `0004`), `openOrCreateDirectConversation` (атомарный RPC `get_or_create_direct_conversation`), `listConversationMessages` (курсорная пагинация `?before=...` и догрузка пропущенных сообщений после переподключения `?after=...`), `sendTextMessage` (идемпотентность по `clientNonce`), `markConversationRead` (RPC `mark_conversation_read`).
- [src/app/api/v1/conversations/route.ts](file:///e:/musey/src/app/api/v1/conversations/route.ts), [src/app/api/v1/conversations/direct/route.ts](file:///e:/musey/src/app/api/v1/conversations/direct/route.ts), [src/app/api/v1/conversations/[id]/messages/route.ts](file:///e:/musey/src/app/api/v1/conversations/[id]/messages/route.ts), [src/app/api/v1/conversations/[id]/read/route.ts](file:///e:/musey/src/app/api/v1/conversations/[id]/read/route.ts): единый REST API (`Bearer JWT` и SSR cookie) с поддержкой отметки прочтения и delta catch-up.
- [src/client/supabase.ts](file:///e:/musey/src/client/supabase.ts): привязка `onAuthStateChange` и `syncSupabaseRealtimeAuth` (`supabase.realtime.setAuth(access_token)`), устраняющая молчаливую потерю RLS-событий `postgres_changes` при cookie/SSR-сессиях и обновлении JWT.
- [src/components/messenger/MessengerShell.tsx](file:///e:/musey/src/components/messenger/MessengerShell.tsx), [src/components/messenger/ChatThreadPanel.tsx](file:///e:/musey/src/components/messenger/ChatThreadPanel.tsx), [src/components/messenger/ConversationSidebar.tsx](file:///e:/musey/src/components/messenger/ConversationSidebar.tsx), [src/components/messenger/NavRail.tsx](file:///e:/musey/src/components/messenger/NavRail.tsx), [src/components/messenger/ContactsWorkspace.tsx](file:///e:/musey/src/components/messenger/ContactsWorkspace.tsx), [src/components/messenger/UserProfileModal.tsx](file:///e:/musey/src/components/messenger/UserProfileModal.tsx):
  - один мультиплексированный WebSocket на пользователя (`musey:user:{userId}` для `postgres_changes` по таблицам `messages`, `conversations`, `conversation_members`, `contacts`, `profiles`, плюс `musey:presence:global` для live-статуса онлайн/оффлайн);
  - per-conversation Broadcast-канал (`musey:conv:{conversationId}`) для ephemeral-индикатора «печатает…» (`typing`) с автоматическим удалением канала при закрытии диалога;
  - отметки прочтения (`✓` / `✓✓`), счётчики непрочитанных сообщений на чатах и иконке в `NavRail`;
  - переподключение с экспоненциальной задержкой (`1.5с..15с`), обработчики `online`/`offline`/`visibilitychange` и delta catch-up (`?after=...` + обновление списков) без `window.location.reload()` и без постоянного поллинга.

---

## 3. Ключевые созданные и обновлённые файлы

- **Миграция и документация**:
  - [supabase/migrations/0002_stage3_discovery_contacts_chats.sql](file:///e:/musey/supabase/migrations/0002_stage3_discovery_contacts_chats.sql)
  - [supabase/migrations/0003_stage3_grants_and_privacy.sql](file:///e:/musey/supabase/migrations/0003_stage3_grants_and_privacy.sql)
  - [supabase/migrations/0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql)
  - [supabase/README.md](file:///e:/musey/supabase/README.md)
  - [plan.md](file:///e:/musey/plan.md)
  - [docs/API_CONTRACTS.md](file:///e:/musey/docs/API_CONTRACTS.md)
- **Контракты и i18n**:
  - [src/contracts/domain.ts](file:///e:/musey/src/contracts/domain.ts), [src/contracts/realtime.ts](file:///e:/musey/src/contracts/realtime.ts), [src/contracts/auth.ts](file:///e:/musey/src/contracts/auth.ts), [src/server/validation/auth.schemas.ts](file:///e:/musey/src/server/validation/auth.schemas.ts)
  - [src/i18n/types.ts](file:///e:/musey/src/i18n/types.ts), [src/i18n/en.ts](file:///e:/musey/src/i18n/en.ts), [src/i18n/ru.ts](file:///e:/musey/src/i18n/ru.ts), [src/i18n/index.ts](file:///e:/musey/src/i18n/index.ts), [src/i18n/locale.server.ts](file:///e:/musey/src/i18n/locale.server.ts), [src/i18n/I18nProvider.tsx](file:///e:/musey/src/i18n/I18nProvider.tsx)
- **Бэкенд-сервисы и маршруты API**:
  - [src/server/services/auth.service.ts](file:///e:/musey/src/server/services/auth.service.ts), [src/server/services/profile.service.ts](file:///e:/musey/src/server/services/profile.service.ts), [src/server/services/discovery.service.ts](file:///e:/musey/src/server/services/discovery.service.ts), [src/server/services/contact.service.ts](file:///e:/musey/src/server/services/contact.service.ts), [src/server/services/messaging.service.ts](file:///e:/musey/src/server/services/messaging.service.ts), [src/server/services/health.service.ts](file:///e:/musey/src/server/services/health.service.ts), [src/server/services/roadmap.service.ts](file:///e:/musey/src/server/services/roadmap.service.ts)
  - [src/app/api/v1/profiles/avatar/route.ts](file:///e:/musey/src/app/api/v1/profiles/avatar/route.ts), [src/app/api/v1/users/search/route.ts](file:///e:/musey/src/app/api/v1/users/search/route.ts), [src/app/api/v1/users/[id]/route.ts](file:///e:/musey/src/app/api/v1/users/[id]/route.ts), [src/app/api/v1/contacts/route.ts](file:///e:/musey/src/app/api/v1/contacts/route.ts), [src/app/api/v1/contacts/[contactUserId]/route.ts](file:///e:/musey/src/app/api/v1/contacts/[contactUserId]/route.ts), [src/app/api/v1/conversations/route.ts](file:///e:/musey/src/app/api/v1/conversations/route.ts), [src/app/api/v1/conversations/direct/route.ts](file:///e:/musey/src/app/api/v1/conversations/direct/route.ts), [src/app/api/v1/conversations/[id]/messages/route.ts](file:///e:/musey/src/app/api/v1/conversations/[id]/messages/route.ts), [src/app/api/v1/conversations/[id]/read/route.ts](file:///e:/musey/src/app/api/v1/conversations/[id]/read/route.ts), [src/app/api/v1/roadmap/route.ts](file:///e:/musey/src/app/api/v1/roadmap/route.ts)
- **Интерфейс и клиент**:
  - [src/client/api-client.ts](file:///e:/musey/src/client/api-client.ts), [src/client/supabase.ts](file:///e:/musey/src/client/supabase.ts)
  - [src/app/layout.tsx](file:///e:/musey/src/app/layout.tsx), [src/app/page.tsx](file:///e:/musey/src/app/page.tsx)
  - Локализованные формы в [src/components/auth/](file:///e:/musey/src/components/auth/AuthShell.tsx)
  - [src/components/common/ModalDialog.tsx](file:///e:/musey/src/components/common/ModalDialog.tsx), [src/components/common/UserAvatar.tsx](file:///e:/musey/src/components/common/UserAvatar.tsx)
  - [src/components/messenger/types.ts](file:///e:/musey/src/components/messenger/types.ts), [src/components/messenger/NavRail.tsx](file:///e:/musey/src/components/messenger/NavRail.tsx), [src/components/messenger/InspectorDrawer.tsx](file:///e:/musey/src/components/messenger/InspectorDrawer.tsx), [src/components/messenger/ConversationSidebar.tsx](file:///e:/musey/src/components/messenger/ConversationSidebar.tsx), [src/components/messenger/UserProfileModal.tsx](file:///e:/musey/src/components/messenger/UserProfileModal.tsx), [src/components/messenger/ContactsWorkspace.tsx](file:///e:/musey/src/components/messenger/ContactsWorkspace.tsx), [src/components/messenger/ChatThreadPanel.tsx](file:///e:/musey/src/components/messenger/ChatThreadPanel.tsx), [src/components/messenger/SettingsWorkspace.tsx](file:///e:/musey/src/components/messenger/SettingsWorkspace.tsx), [src/components/messenger/MessengerShell.tsx](file:///e:/musey/src/components/messenger/MessengerShell.tsx)

---

## 4. SQL-миграции Stage 3 и политики безопасности (RLS)

Файлы миграций: [0002_stage3_discovery_contacts_chats.sql](file:///e:/musey/supabase/migrations/0002_stage3_discovery_contacts_chats.sql), [0003_stage3_grants_and_privacy.sql](file:///e:/musey/supabase/migrations/0003_stage3_grants_and_privacy.sql) и [0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql).

- **Профиль и поиск**: колонка `preferred_locale` (`0002`), колонки приватности `discoverable_by_username`, `avatar_visibility`, `bio_visibility` + helper `can_view_profile_field(...)` (`0003`), расширение `pg_trgm` для индекса по `username_lower`.
- **Табличные права (`0003`)**: явные `GRANT USAGE ON SCHEMA public` и `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` для `profiles`, `contacts`, `conversations`, `conversation_members`, `messages` с сохранением всех RLS-политик (устраняет `42501 permission denied` / HTTP `500` на `/api/v1/contacts` и `/api/v1/conversations/direct`).
- **Таблицы**:
  - `public.conversations` (`type`, детерминированный `direct_key`, `last_message_at`, `last_message_preview`, `last_message_sender_id`)
  - `public.conversation_members` (включая `last_read_at`)
  - `public.messages` (уникальный индекс `messages_sender_nonce_uidx` по `(conversation_id, sender_id, client_nonce)` и триггер `handle_message_insert()` для обновления метаданных диалога и продвижения `last_read_at` отправителя в `0004`)
  - `public.contacts`
- **Функции (`SECURITY DEFINER`)**: `is_conversation_member(conv_id, uid)`, `can_view_profile_field(profile_owner, viewer_id, visibility)`, `search_users_by_username(search_query, max_results)`, `get_public_profile(target_user_id)`, `get_or_create_direct_conversation(target_user_id)`, `mark_conversation_read(conv_id, read_until)` (`0004`), `get_conversation_sync_state()` (`0004`).
- **Политики RLS**:
  - `profiles`: `profiles_select_own`, `profiles_select_contacts_and_peers` (общий публичный скрапинг `profiles` закрыт).
  - `contacts`: `contacts_select_own`, `contacts_insert_own`, `contacts_delete_own`.
  - `conversations`, `conversation_members`, `messages`: `conversations_select_member`, `conversation_members_select_member`, `conversation_members_update_own` (`0004`), `messages_select_member`, `messages_insert_member`, `messages_update_own`, `messages_delete_own`.
- **Storage (`avatars`)**: публичный на чтение bucket `avatars` (`file_size_limit = 2 MB`, `image/jpeg`, `image/png`, `image/webp`) с политиками `avatars_public_read`, `avatars_insert_own`, `avatars_update_own`, `avatars_delete_own`.
- **Realtime (`0002` + `0004`)**: `REPLICA IDENTITY FULL` и публикация `supabase_realtime` для таблиц `messages`, `conversations`, `conversation_members`, `contacts`, `profiles`.

### Состояние удалённой базы Supabase (`lslmeowqhfxdsktmoayd`)
- **`0001`, `0002` и `0003` применены и проверены**:
  - Таблицы с активной защитой RLS (`anon` получает `401 / 42501 permission denied`): `public.profiles`, `public.conversations`, `public.conversation_members`, `public.messages`, `public.contacts`.
  - Колонки приватности `0003` и `can_view_profile_field(...)` активны на сервере (`401 / 42501` для `anon`).
  - RPC-функции с закрытым доступом для `anon` (`401 / 42501 permission denied for function`): `search_users_by_username(search_query, max_results)`, `get_public_profile(target_user_id)`, `get_or_create_direct_conversation(target_user_id)`, `is_conversation_member(conv_id, uid)`.
  - Storage bucket `avatars`: существует, `/storage/v1/object/list/avatars` отвечает `200 []`.
- **`0004_realtime_sync_and_read_receipts.sql` ещё не применена удалённо**:
  - Проверка REST (`POST /rest/v1/rpc/get_conversation_sync_state` и `mark_conversation_read`) вернула `404 PGRST202` (функции ещё не созданы в удалённой схеме `public`).
  - До выполнения `0004` приложение работает с откатом (`unreadCount: 0`, `peerLastReadAt: null`), но live-синхронизация `conversation_members` / `contacts` / `profiles`, счётчики непрочитанного и отметки прочтения `✓✓` на БД требуют наката `0004` в Supabase SQL Editor.
- **Supabase Auth (`/auth/v1/settings`)**: `mailer_autoconfirm: false` — новые аккаунты требуют реального подтверждения email-ссылки.

---

## 5. Результаты проверок

### 5.1. Успешно пройденные проверки (после финальных изменений кода)
- `npm.cmd run typecheck` (`tsc --noEmit`): `0` ошибок.
- `npm.cmd run lint` (`eslint .`): `0` ошибок, `0` предупреждений (включая правила `react-hooks/set-state-in-effect`).
- `npm.cmd run build` (`next build`): собраны все страницы, `src/proxy.ts` и маршруты `/api/v1/*`, включая новый `/api/v1/conversations/[id]/read`.
- **Проверка секретов**: в `src/` не найдено `service_role` или `sb_secret_`.
- **Паритет словарей i18n и скан JSX**: `315` ключей в `en.ts` и `ru.ts`, `Missing in RU: []`, `Missing in EN: []`; `0` захардкоженных английских `aria-label`/`placeholder`/`title` в `src/components/`.
- **Запуск через [Запустить Musey.bat](file:///e:/musey/Запустить%20Musey.bat) на `:3000`**:
  - BAT-скрипт автоматически очистил production `.next` (`BUILD_ID`) и поднял `next dev --turbopack` на `:3000` (`Ready in 555ms`).
  - `GET /api/v1/health`: `200` (`stage: 3`).
  - `POST /api/v1/conversations/:id/read` без сессии -> `401`, с поддельным JWT -> `401`, с чужим `Origin: https://evil.example` -> `403`.
  - `GET /api/v1/conversations/:id/messages?after=...` без сессии -> `401`.
- **Живой WebSocket-тест Supabase Realtime (два независимых клиента)**:
  - `Broadcast` на `musey:conv:*` (`event: 'typing'`): доставлен между двумя клиентами за `91ms`.
  - `Presence` на `musey:presence:*`: оба клиента перешли в `SUBSCRIBED`, событие `sync` зафиксировало оба ID, `untrack()` инициировал событие `leave`.
- **Браузерная проверка на `http://localhost:3000/auth/login?next=%2F` (`1280x800` и `390x844`)**:
  - `0` ошибок консоли и неперехваченных ошибок страницы;
  - `15` секунд простоя на `1280x800`: URL остался `http://localhost:3000/auth/login?next=%2F`, количество сетевых запросов осталось `22 -> 22` (`0` самопроизвольных перезагрузок);
  - переключение `EN <-> RU` и темы `Dark <-> Light` работают без перезагрузки, `0` горизонтального переполнения на `1280x800` и `390x844`.

### 5.2. Непроверенные / заблокированные сценарии (требуют наката `0004` и двух подтверждённых аккаунтов)
- До выполнения [0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql) в Supabase SQL Editor и наличия двух подтверждённых аккаунтов не проверены в живой сессии двух пользователей:
  - мгновенное появление входящего/исходящего сообщения по RLS-защищённому `postgres_changes` на таблице `messages` (с `syncSupabaseRealtimeAuth`);
  - живое обновление счётчика непрочитанных (`unreadCount`), `✓`/`✓✓` (`mark_conversation_read` -> `conversation_members`), превью боковой панели и пересчёт `get_conversation_sync_state()` при переключении вкладок и после F5;
  - live-синхронизация таблиц `contacts` и `profiles` без перезагрузки;
  - восстановление пропущенных сообщений через `?after=...` после искусственного разрыва/восстановления сети (`offline` -> `online`).

---

## 6. Необходимые ручные шаги в Supabase Dashboard

1. Открыть проект `lslmeowqhfxdsktmoayd` в **Supabase Dashboard -> SQL Editor**.
2. Выполнить скрипт [supabase/migrations/0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql).
3. Для сквозного теста двух аккаунтов авторизоваться двумя подтверждёнными аккаунтами (при необходимости переключить **Confirm email** в **Authentication -> Sign In / Providers -> Email** на время разработки).

---

## 7. Что сознательно не входит в Stage 3 (отложено на Stages 4–7)

- Медиа-вложения (фото, видео, документы, голосовые сообщения) и приватные бакеты `attachments` / `voice-notes` (Stage 4).
- Ответы на сообщения (`replyToId`), пересылка, редактирование, удаление у собеседника и реакции (Stage 4).
- Групповые чаты, каналы, папки/архивы, персистентные уведомления, чёрный список, опросы и боты (Stage 5).
- WebRTC звонки, Stories и клиентское E2EE-шифрование (Stage 6).
- OpenAPI 3.1 спецификация, внешнее Redis/WAF-ограничение частоты запросов и аудит безопасности (Stage 7).

## 8. Предложение для Stage 4

Следующий логичный шаг после выполнения миграции `0004` и сквозного теста двух подтверждённых аккаунтов — **Stage 4 (Rich Messaging Actions & Media Attachments)**:
1. Приватные Storage buckets (`attachments`, `voice-notes`) с проверкой членства в диалоге и выдачей signed URLs.
2. Полноценные ответы (`replyToId`), пересылка, редактирование, удаление у собеседника и реакции на сообщения поверх уже работающего Realtime-канала (`UPDATE` / `DELETE`).
