# MUSEY Desktop (Windows `.exe`)

Electron-оболочка загружает прод-версию [MUSEY](https://musey-lovat.vercel.app), поэтому все обновления сайта приходят автоматически без пересборки `.exe`.

Зависимости Electron изолированы в папке `desktop/` и не смешиваются с корневым `package.json`.

## Команды сборки и запуска

```powershell
cd desktop
npm install
npm run start
```

Локальный запуск (`npm run start`) откроет окно MUSEY с поддержкой камеры, микрофона (для звонков и кружочков), уведомлений и одного экземпляра приложения.

Для сборки установщика Windows (x64 NSIS):

```powershell
npm run dist
```

Готовый установщик появится в:
- `desktop/dist/MUSEY Setup 0.1.0.exe`

## Предупреждение Windows SmartScreen

Поскольку `.exe` пока не подписан платной EV/OV Code Signing подписью, при первом запуске на другом ПК Windows Defender SmartScreen может показать окно **«Система Windows защитила ваш компьютер»**.
Нажмите **«Подробнее» → «Выполнить в любом случае»**. Для публичного релиза позже можно добавить подпись (CSC_LINK / Azure Trusted Signing).
