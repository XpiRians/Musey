# MUSEY — Отчёт о состоянии Stage 4 (Медиафайлы и редактор аватара)

## 1. Область этапа
- Временное серверное хранение медиафайлов чата по модели WhatsApp (срок жизни до 30 дней, приватный bucket `attachments`, без вечного архива на сервере).
- Отправка и получение фотографий, видео, голосовых сообщений и документов с предпросмотром, прогрессом `%`, отменой, повтором, скачиванием на устройство и синхронизацией через Supabase Realtime.
- Полноценный круговой редактор аватара (обрезка в круг, перетаскивание, масштабирование, живой предпросмотр до сохранения) и мгновенное обновление аватара у собеседников через Realtime при постоянном хранении в отдельном bucket `avatars`.
- Безопасный серверный механизм регулярной очистки просроченных вложений.

---

## 2. Реализованная функциональность

### 2.1. Временное хранилище и безопасность (модель WhatsApp, до 30 дней)
- **Таблица метаданных `public.message_attachments`** в [0005_stage4_media_and_avatars.sql](file:///e:/musey/supabase/migrations/0005_stage4_media_and_avatars.sql): хранит `conversation_id`, `message_id`, `uploader_id`, `kind`, `storage_path`, `file_name`, `mime_type`, `byte_size`, `width`, `height`, `duration_ms`, `waveform`, `status` (`uploading` | `ready` | `expired` | `failed`), `expires_at` (`now() + interval '30 days'`), `deleted_from_storage_at`, `cleanup_attempts`, `last_cleanup_error`.
- **Приватный bucket `attachments`**: `public = false`, лимит 50 МБ на уровне bucket и жёсткие лимиты по категориям (`image` 10 МБ, `voice` 10 МБ, `document` 25 МБ, `video` 50 МБ) в [src/contracts/attachments.ts](file:///e:/musey/src/contracts/attachments.ts).
- **RLS-политики**: доступ к `message_attachments` и объектам `attachments/<conversation_id>/<user_id>/...` в Storage разрешён только аутентифицированным участникам соответствующего диалога (`is_conversation_member`). Исполняемые файлы, скрипты и SVG/HTML заблокированы расширением и проверкой магических байтов первых 64 байт на сервере в [src/server/services/attachment.service.ts](file:///e:/musey/src/server/services/attachment.service.ts).
- **Просроченные файлы**: после удаления серверной копии (`status = 'expired'` или отсутствие объекта) интерфейс [src/components/messenger/MessageAttachmentView.tsx](file:///e:/musey/src/components/messenger/MessageAttachmentView.tsx) показывает карточку «Файл больше недоступен · 30 дней истекли» без битых картинок и ошибок.

### 2.2. API-маршруты Stage 4
- `POST /api/v1/conversations/:id/attachments/upload-session` ([route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/attachments/upload-session/route.ts)): проверяет членство, лимиты, MIME/имя файла, генерирует безопасный серверный путь и выдаёт signed upload URL.
- `POST /api/v1/conversations/:id/messages` и `GET /api/v1/conversations/:id/messages/:messageId` ([messages/route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/messages/route.ts), [[messageId]/route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/messages/%5BmessageId%5D/route.ts)): связывает загруженные вложения после проверки байтов и подписи, сохраняет пагинацию `?before=` / delta sync `?after=` и обеспечивает мгновенную гидратацию медиа при Realtime-событии.
- `GET /api/v1/attachments/:attachmentId` и `DELETE /api/v1/attachments/:attachmentId` ([attachments/[attachmentId]/route.ts](file:///e:/musey/src/app/api/v1/attachments/%5BattachmentId%5D/route.ts)): выдаёт короткоживущие подписанные ссылки для просмотра или скачивания (`?download=1` с `Content-Disposition: attachment`) либо отменяет/удаляет незавершённую загрузку.
- `POST /api/v1/internal/cleanup-media` ([cleanup-media/route.ts](file:///e:/musey/src/app/api/v1/internal/cleanup-media/route.ts)) и Edge Function [supabase/functions/cleanup-expired-media/index.ts](file:///e:/musey/supabase/functions/cleanup-expired-media/index.ts): серверная и идемпотентная очистка просроченных объектов (`FOR UPDATE SKIP LOCKED`, не трогает активные загрузки `< 24ч`).

### 2.3. Интерфейс чата и медиаплееры
- [src/components/messenger/ChatThreadPanel.tsx](file:///e:/musey/src/components/messenger/ChatThreadPanel.tsx): кнопка скрепки с меню выбора («Фото», «Видео», «Документ»), drag-and-drop и вставка изображений из буфера, панель подготовки до 5 файлов с XHR-прогрессом `0..100%`, отменой загрузки (`xhr.abort()` + `DELETE`), повтором при сбое и записью голосовых сообщений (`MediaRecorder` + `AnalyserNode` waveform + таймер).
- [src/components/messenger/MediaLightboxModal.tsx](file:///e:/musey/src/components/messenger/MediaLightboxModal.tsx): просмотр фотографий в увеличенном виде с навигацией и кнопкой скачивания.
- [src/components/messenger/VoiceMessagePlayer.tsx](file:///e:/musey/src/components/messenger/VoiceMessagePlayer.tsx): воспроизведение голосовых сообщений с интерактивной волной (`waveform`), отображением длительности и скачиванием.
- [src/components/messenger/ConversationSidebar.tsx](file:///e:/musey/src/components/messenger/ConversationSidebar.tsx) и [src/components/messenger/MessengerShell.tsx](file:///e:/musey/src/components/messenger/MessengerShell.tsx): локализованные превью в списке чатов, приём медиа/голосовых при `body = null`, live-подписка на `message_attachments` и автоматическое обновление открытой карточки профиля при смене аватара.

### 2.4. Редактор аватара
- [src/components/messenger/AvatarCropModal.tsx](file:///e:/musey/src/components/messenger/AvatarCropModal.tsx) и [src/components/messenger/SettingsWorkspace.tsx](file:///e:/musey/src/components/messenger/SettingsWorkspace.tsx): круглая область обрезки, перетаскивание мышью/тачем/клавиатурой, зум колесом/кнопками/ползунком (`1.0x..3.5x`), живой предпросмотр вида для других пользователей и экспорт в `512x512` WebP/PNG перед отправкой в постоянный bucket `avatars`.

---

## 3. Созданные и изменённые файлы

- **SQL и Supabase Edge Function**:
  - [supabase/migrations/0005_stage4_media_and_avatars.sql](file:///e:/musey/supabase/migrations/0005_stage4_media_and_avatars.sql)
  - [supabase/functions/cleanup-expired-media/index.ts](file:///e:/musey/supabase/functions/cleanup-expired-media/index.ts)
  - [supabase/README.md](file:///e:/musey/supabase/README.md)
- **Контракты, валидация и серверная логика**:
  - [src/contracts/attachments.ts](file:///e:/musey/src/contracts/attachments.ts), [src/contracts/domain.ts](file:///e:/musey/src/contracts/domain.ts), [src/contracts/index.ts](file:///e:/musey/src/contracts/index.ts)
  - [src/server/validation/auth.schemas.ts](file:///e:/musey/src/server/validation/auth.schemas.ts)
  - [src/server/services/attachment.service.ts](file:///e:/musey/src/server/services/attachment.service.ts), [src/server/services/messaging.service.ts](file:///e:/musey/src/server/services/messaging.service.ts), [src/server/services/health.service.ts](file:///e:/musey/src/server/services/health.service.ts), [src/server/services/roadmap.service.ts](file:///e:/musey/src/server/services/roadmap.service.ts)
  - [src/app/api/v1/conversations/[id]/attachments/upload-session/route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/attachments/upload-session/route.ts), [src/app/api/v1/conversations/[id]/messages/route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/messages/route.ts), [src/app/api/v1/conversations/[id]/messages/[messageId]/route.ts](file:///e:/musey/src/app/api/v1/conversations/%5Bid%5D/messages/%5BmessageId%5D/route.ts), [src/app/api/v1/attachments/[attachmentId]/route.ts](file:///e:/musey/src/app/api/v1/attachments/%5BattachmentId%5D/route.ts), [src/app/api/v1/internal/cleanup-media/route.ts](file:///e:/musey/src/app/api/v1/internal/cleanup-media/route.ts)
- **Клиент, i18n и компоненты**:
  - [src/client/api-client.ts](file:///e:/musey/src/client/api-client.ts)
  - [src/i18n/types.ts](file:///e:/musey/src/i18n/types.ts), [src/i18n/en.ts](file:///e:/musey/src/i18n/en.ts), [src/i18n/ru.ts](file:///e:/musey/src/i18n/ru.ts)
  - [src/components/messenger/types.ts](file:///e:/musey/src/components/messenger/types.ts), [src/components/messenger/AvatarCropModal.tsx](file:///e:/musey/src/components/messenger/AvatarCropModal.tsx), [src/components/messenger/MediaLightboxModal.tsx](file:///e:/musey/src/components/messenger/MediaLightboxModal.tsx), [src/components/messenger/VoiceMessagePlayer.tsx](file:///e:/musey/src/components/messenger/VoiceMessagePlayer.tsx), [src/components/messenger/MessageAttachmentView.tsx](file:///e:/musey/src/components/messenger/MessageAttachmentView.tsx), [src/components/messenger/ChatThreadPanel.tsx](file:///e:/musey/src/components/messenger/ChatThreadPanel.tsx), [src/components/messenger/SettingsWorkspace.tsx](file:///e:/musey/src/components/messenger/SettingsWorkspace.tsx), [src/components/messenger/ConversationSidebar.tsx](file:///e:/musey/src/components/messenger/ConversationSidebar.tsx), [src/components/messenger/UserProfileModal.tsx](file:///e:/musey/src/components/messenger/UserProfileModal.tsx), [src/components/messenger/MessengerShell.tsx](file:///e:/musey/src/components/messenger/MessengerShell.tsx)
- **Конфигурация и документация**:
  - [tsconfig.json](file:///e:/musey/tsconfig.json), [plan.md](file:///e:/musey/plan.md), [docs/API_CONTRACTS.md](file:///e:/musey/docs/API_CONTRACTS.md)

---

## 4. Фактически пройденные проверки

- `npm.cmd run typecheck` (`tsc --noEmit`): `0` ошибок.
- `npm.cmd run lint` (`eslint .`): `0` ошибок, `0` предупреждений.
- `npm.cmd run build` (`next build`): собраны все маршруты, включая 4 новых эндпоинта Stage 4.
- **Проверка i18n и секретов**: `359 / 359` ключей в `en.ts` / `ru.ts` (паритет 100%), `0` захардкоженных английских атрибутов в JSX, `0` сервисных ключей или секретов в клиентском коде.
- **Модульная проверка контрактов (`ATTACHMENT_CONTRACT_RULES_OK`)**: блокировка `.exe`, `.bat`, `.html`, `.svg`, `.ps1`, `.apk`, `.sh`, проверка MIME и лимитов `10/25/50 МБ`, санитизация имён и форматирование размеров/длительности.
- **Живые HTTP-проверки безопасности на `http://localhost:3000`**:
  - `GET /api/v1/health` -> `200` (`stage: 4`, `version: 0.4.0`, `capabilities.attachments: true`);
  - `POST /api/v1/conversations/:id/attachments/upload-session` (без сессии / поддельный JWT) -> `401`, чужой `Origin` -> `403`;
  - `GET /api/v1/attachments/:id` без сессии -> `401`; `DELETE` без сессии -> `401`, чужой `Origin` -> `403`;
  - `GET /api/v1/conversations/:id/messages/:messageId` без сессии -> `401`;
  - `POST /api/v1/internal/cleanup-media` без секретных env -> `501` (`NOT_IMPLEMENTED`).
- **Браузерная проверка на `http://localhost:3000` (`1280x800` и `390x844`)**:
  - На `/auth/login?next=%2F`: `0` ошибок консоли, `10` секунд стабильности (`24 -> 24` запроса, `0` перезагрузок), переключение `EN <-> RU` и `Dark <-> Light`, `0` горизонтального переполнения на десктопе и мобильном экране.

---

## 5. Непроверенные сценарии и необходимые действия в Supabase Dashboard

- Удалённая проверка REST подтвердила: `public.message_attachments` ещё не создана (`404 PGRST205`), а также [0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql) ещё ожидает наката.
- **Что нужно выполнить в Supabase Dashboard**:
  1. Открыть **SQL Editor** и последовательно выполнить [0004_realtime_sync_and_read_receipts.sql](file:///e:/musey/supabase/migrations/0004_realtime_sync_and_read_receipts.sql), затем [0005_stage4_media_and_avatars.sql](file:///e:/musey/supabase/migrations/0005_stage4_media_and_avatars.sql).
  2. Развернуть [cleanup-expired-media](file:///e:/musey/supabase/functions/cleanup-expired-media/index.ts) (`supabase functions deploy cleanup-expired-media --no-verify-jwt`), задать секрет `CLEANUP_CRON_SECRET` и включить расписание запуска в **Integrations -> Cron (`pg_cron` + `pg_net`)**.
- **Что пока не протестировано в живой 2-пользовательской сессии** (требует наката `0004` + `0005` и двух подтверждённых аккаунтов):
  - реальная сквозная отправка/получение фото (с лайтбоксом), видео (с плеером), голосового сообщения (запись с микрофона + плеер) и документа между двумя аккаунтами без F5 и сохранение после перелогина;
  - отказ в доступе к вложению для постороннего пользователя;
  - обрезка аватара в реальном браузере и Realtime-обновление его у собеседника;
  - фактический цикл очистки просроченного файла с проверкой состояния «Файл больше недоступен».
