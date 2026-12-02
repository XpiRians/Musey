# MUSEY Android (APK через PWABuilder)

PWA уже настроена (`public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, иконки `192/512/maskable` в `public/icons/`). Приложение загружает ваш сайт на Vercel, поэтому обновления интерфейса будут приходить сразу.

## 1. Деплой на Vercel

Убедитесь, что свежие файлы (`manifest.webmanifest`, `sw.js`, `offline.html`, `.well-known/assetlinks.json`, `icons/*`) задеплоены на `https://musey-lovat.vercel.app`.

## 2. Генерация APK на PWABuilder

1. Откройте [https://www.pwabuilder.com](https://www.pwabuilder.com).
2. Введите URL: `https://musey-lovat.vercel.app` и нажмите **Start**.
3. После проверки Manifest и Service Worker нажмите **Package for stores → Android → Generate Package**.
4. Основные поля (All Settings):
   - **Package ID**: `com.musey.app` (должен совпадать с `package_name` в `public/.well-known/assetlinks.json`)
   - **App name**: `MUSEY`
   - **Launcher name**: `MUSEY`
   - **Theme color / Background color**: `#17212b` / `#0e1621`
   - **Signing key**: выберите **New** (для первого APK), скачается zip-архив с `.apk`, `.aab` и файлом ключа.

## 3. Где взять SHA-256 и убрать адресную строку браузера (TWA)

1. В скачанном из PWABuilder архиве откройте файл **`signing-key-info.txt`** (либо выполните локально):
   ```powershell
   keytool -list -v -keystore signing.keystore -alias my-key-alias
   ```
2. Скопируйте строку **SHA256** (вида `AA:BB:CC:...`).
3. Откройте `public/.well-known/assetlinks.json`, замените `"REPLACE_WITH_YOUR_SHA256_CERT_FINGERPRINT"` на ваш отпечаток SHA-256 и задеплойте на Vercel.
4. Проверьте доступность в браузере: `https://musey-lovat.vercel.app/.well-known/assetlinks.json`.
5. Установите `.apk` на телефон и выдайте разрешения на камеру/микрофон для звонков и кружочков.
