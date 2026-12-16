[English](README.md) | Русский

<p align="center">
  <img src="packages/app/public/favicon-v3.svg" width="72" height="72" alt="">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/app/public/kikicode-wordmark-dark.svg">
    <img src="packages/app/public/kikicode-wordmark-light.svg" alt="KikiCode" width="420" height="76">
  </picture>
</p>

<p align="center"><strong>Локальный форк OpenCode, в котором работают встроенные бесплатные модели и который не лезет в OpenCode.</strong></p>

<p align="center">На базе OpenCode v2.3.0 · Десктопное приложение, CLI, веб-интерфейс и TUI</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Bun 1.4.4" src="https://img.shields.io/badge/bun-1.4.4-black.svg">
  <img alt="Base: OpenCode v2.3.0" src="https://img.shields.io/badge/base-OpenCode%20v2.3.0-4b5563.svg">
  <a href="https://github.com/kiki-koteyka/KikiCode/releases"><img alt="GitHub Releases" src="https://img.shields.io/badge/releases-GitHub-007ec6.svg"></a>
</p>

<p align="center">
  <a href="#возможности">Возможности</a> ·
  <a href="#получить-kikicode">Получить KikiCode</a> ·
  <a href="#командная-строка">Командная строка</a> ·
  <a href="#изоляция-данных">Изоляция данных</a> ·
  <a href="#сборка-из-исходников">Сборка из исходников</a> ·
  <a href="#статус-проекта">Статус</a>
</p>

## Возможности

| Возможность | Что получаете |
| --- | --- |
| **Бесплатные модели** | Встроенные бесплатные модели opencode.ai продолжают работать через переключатель версии (Settings → KikiCode → Free models, включён по умолчанию). Если его выключить, уходит настоящая версия CLI и бесплатные модели перестают отвечать (HTTP 426). Без обхода квот и fallback-маршрутизации. |
| **Kiki Prompt Engine** | Переключатель `Auto JB` в композере включает промпт, а шеврон открывает компактные настройки; в TUI — `/kikicode`, в CLI — `kikicode kiki on` / `off`. Каждый запрос получает **глобальный профиль** (всегда первым) и **профиль модели**: `Auto` подбирает модельный профиль по текущим provider/model (побеждает самый длинный match-токен), а если ни один токен не совпал — ближайший model-scoped профиль по имени; `None` оставляет только глобальный, либо профиль выбирается вручную. Те же настройки есть в Settings → KikiCode → Prompt engine (`global` / `model`, итоговый набор и джейлбрейки). Профили — markdown-файлы в `~/.config/kikicode/kiki/prompts/`. Пока переключатель включён, поиск `AGENTS.md` в проекте подавляется. |
| **Джейлбрейки с GitHub** | Опциональная загрузка community-профилей промптов из `togg53192-cmd/jailbreaks` (Settings → KikiCode → Prompt engine → Jailbreaks, TUI `/kikicode` → `Jailbreaks`, CLI `kikicode kiki jailbreaks sync`). Промпты не вложены в репозиторий: каждый становится model-scoped профилем `jb-*` в `~/.config/kikicode/kiki/prompts/`, показывается под именем модели из README с папкой репозитория и подхватывается автоматически по чистым match-токенам; в окне есть поиск, выбор одного профиля, панель `Selected (N)` и одна кнопка Apply, которая ставит его профилем модели (или возвращает Auto, если ничего не выбрано). Свои профили не трогаются, загруженные можно удалить. |
| **Оформление** | 30 тем: Default и ещё 14 тёмных и 15 светлых пресетов, выбор фона и акцентного цвета. Изменения сразу предпросматриваются во всём интерфейсе до сохранения; сохранённая тема применяется при запуске. |
| **Агенты и субагенты** | Создание, редактирование и удаление своих агентов в виде markdown-файлов в `~/.config/kikicode/agents/<id>.md`: режим, модель, лимит шагов, промпт и права по инструментам. Встроенных агентов (Build, Plan, General, Explore) можно выключить. В пикере агентов (TUI, веб-интерфейс и десктоп) секция **Suggested** всегда ставит вашего агента `Kiki` первым, а затем — агентов, чьи имена совпадают с текущей моделью (семейство, версия и вариант, ближайшие выше, до пяти); у длинного списка появляется скроллбар справа. |
| **Сессии OpenCode** | Если существует `~/.local/share/opencode/opencode.db`, сервер подключает её на чтение и запись как второй источник сессий. Сессии OpenCode и KikiCode показываются в одном списке: TUI-пикер сессий и список недавних сессий в веб/десктопе группируют их по источнику (`OpenCode` и `KikiCode`), в сайдбаре сессии KikiCode помечаются, открытие и правки уходят в базу-владельца сессии, новые сессии пишутся в базу KikiCode. `~/.config/opencode` (провайдеры, `AGENTS`, skills, MCP) загружается ниже собственного конфига KikiCode. Живой сервер OpenCode не нужен; `KIKICODE_SOURCES=0` отключает объединение баз. |
| **Импорт из OpenCode** | Импорт только на чтение из существующей установки OpenCode: настройки, ключи провайдеров и аккаунты, сессии с сообщениями и usage, агенты, расширения, состояние моделей и сессий, история промптов. Каждую категорию (включая отдельные сессии, агентов, ключи и файлы) можно выбрать чекбоксами, а не копировать целиком. Существующие файлы KikiCode перед заменой сохраняются в бэкап, импортированные строки вливаются в собственную базу KikiCode. Повторный запуск синхронизирует новые и изменившиеся сессии и ключи. |
| **Изоляция данных** | Свои каталоги конфига, данных, кэша и состояния, имя CLI, id десктопного приложения, deep-link схема и порты сервиса. Файлы KikiCode остаются своими; при наличии OpenCode его конфиг читается как базовый слой, а база подключается для общих сессий. |
| **Обновления из приложения** | Упакованные десктоп-сборки обновляются из GitHub Releases той же кнопкой **Проверить обновления** и пилюлей в заголовке: новый релиз показывает список изменений, скачивает Windows-инсталлятор, проверяет его SHA-256 по `SHA256SUMS`, ставит поверх работающего приложения и перезапускает; «Что нового» после перезапуска показывает заметки релиза. Встроенные апдейтеры OpenCode не используются; отдельные CLI и веб-интерфейс обновляются вручную. |

Подробности реализации, API и форматы файлов — в [KIKICODE.md](KIKICODE.md).

## Получить KikiCode

Последнюю сборку можно скачать на странице [GitHub Releases](https://github.com/kiki-koteyka/KikiCode/releases).

| Что | Как получить |
| --- | --- |
| **Desktop-приложение** | `kikicode-desktop-win-x64.exe` — one-click инсталлятор для текущего пользователя (без прав администратора; создаёт ярлыки; без цифровой подписи, поэтому SmartScreen может предупредить). Внутри UI и локальный CLI-сервер. |
| **CLI и TUI** | `kikicode-cli-win-x64.zip` — отдельный `kikicode.exe` (опционально; в десктопе есть **Install CLI**). |
| **Контрольные суммы** | `SHA256SUMS` — SHA-256 для всех ассетов релиза. |
| **Веб-интерфейс** | Идёт вместе с CLI; запуск через `kikicode serve` |
| **Из исходников** | См. [Сборка из исходников](#сборка-из-исходников) |

Упакованные десктоп-сборки обновляются сами из GitHub Releases: **Settings → Updates → Проверить обновления** (или пилюля обновления в заголовке) показывает список изменений релиза, скачивает `kikicode-desktop-win-x64.exe`, проверяет `SHA256SUMS`, ставит поверх работающего приложения и перезапускается; «Что нового» после перезапуска показывает те же заметки. Отдельные CLI и веб-интерфейс обновляются вручную.

## Командная строка

| Команда | Что делает |
| --- | --- |
| `kikicode` | Открыть TUI в текущем каталоге |
| `kikicode serve --port 4096 --hostname 127.0.0.1` | Запустить локальный сервер и веб-интерфейс |
| `kikicode kiki status` | Показать состояние промпта, оформления и переключателя версии |
| `kikicode kiki spoof status` | Показать определённую версию апстрима и переключатель (`on`, `off` — изменить) |
| `kikicode kiki ...` | Профили промптов и оформление: `global`, `model`, `profiles`, `on`, `off`, `appearance` |

## Изоляция данных

| Пункт | Значение |
| --- | --- |
| Конфиг | `~/.config/kikicode` |
| Данные | `~/.local/share/kikicode` |
| Кэш | `~/.cache/kikicode` |
| Состояние | `~/.local/state/kikicode` |
| Профили промптов | `~/.config/kikicode/kiki/prompts/` |
| Свои агенты | `~/.config/kikicode/agents/<id>.md` |
| Переключатель версии | `~/.config/kikicode/kiki/upstream.json` |
| Команда CLI | `kikicode` |
| id десктопного приложения | `com.kikicode.desktop` (`com.kikicode.desktop.dev`, `com.kikicode.desktop.beta` для dev/beta) |
| Deep-link схема | `kikicode://` |

KikiCode держит собственные каталоги конфига, данных, кэша и состояния, а порты managed service используют отдельный диапазон; подробности — в [KIKICODE.md](KIKICODE.md). Если установлен OpenCode, `~/.config/opencode` загружается как менее приоритетный слой конфига, а `~/.local/share/opencode/opencode.db` подключается на чтение и запись как дополнительный источник сессий — сессии OpenCode открываются без копирования и без живого сервера OpenCode. `KIKICODE_SOURCES=0` отключает объединение баз.

## Сборка из исходников

Проверено в Windows с Bun 1.4.4. Из корня репозитория:

```powershell
bun install --frozen-lockfile

$env:OPENCODE_CHANNEL = "dev"
$env:OPENCODE_VERSION = "0.1.0-kiki.1"

bun run packages/cli/script/build.ts --single --skip-install --outdir=dist

# Windows-десктоп находит собранный CLI через каталог baseline-пакета
New-Item -ItemType Junction -Path packages\cli\dist\cli-windows-x64-baseline -Target packages\cli\dist\cli-windows-x64
Set-Location packages\desktop
bun run build
cmd /c rmdir ..\cli\dist\cli-windows-x64-baseline
```

- Результат CLI: `packages/cli/dist/cli-<target>/bin/opencode.exe` (или `opencode` в Unix). Без `--skip-web-ui` в сборку встраивается локальный веб-интерфейс.
- Результат desktop: `packages/desktop/out`; `bun run pack` из `packages/desktop` упаковывает приложение без подписи в `dist/desktop/` в корне репозитория.

| Переменная | Значения | Назначение |
| --- | --- | --- |
| `OPENCODE_CHANNEL` | `dev` (по умолчанию), `beta`, `latest` (стабильный; скрипты десктопа также принимают `prod`) | Идентичность приложения, иконки и канал встроенного CLI. Релизный CLI собирать с `latest`, а не с `prod`: канал сервиса CLI называется `latest` (`service.json`, порт 28910) |
| `OPENCODE_VERSION` | например `0.1.0-kiki.1` | Версия приложения и встроенного CLI |
| `OPENCODE_TARGET` | `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64` | Платформа сборки; по умолчанию текущая |

Запуск веб-интерфейса из собранного CLI:

```powershell
packages\cli\dist\cli-<target>\bin\opencode.exe serve --port 4096 --hostname 127.0.0.1
```

Точный каталог `cli-<target>` зависит от платформы сборки. Если задан `OPENCODE_SERVER_PASSWORD`, открыть `http://127.0.0.1:4096/?auth_token=<base64(opencode:PASSWORD)>`.

## Статус проекта

| Пункт | Статус |
| --- | --- |
| База | OpenCode v2.3.0 |
| Апстрим | OpenCode 2.6.4 ещё не перенесён |
| Обновления | Десктоп: GitHub Releases (changelog + проверенный инсталлятор); CLI и веб: вручную |

## Структура репозитория

| Путь | Содержимое |
| --- | --- |
| `packages/app` | Веб-интерфейс |
| `packages/cli` | CLI и сборка standalone-бинарника |
| `packages/desktop` | Electron-оболочка десктопного приложения и упаковка |
| `packages/tui` | Терминальный интерфейс |
| `packages/gui-plugins` | GUI-плагины десктопа (терминал, браузер, SSH, WSL) |
| `packages/core`, `packages/server`, `packages/protocol`, `packages/sdk` | Runtime, сервер, API-протокол и SDK |
| `packages/ai` | Реализации провайдеров и протоколов |

## Лицензия и атрибуция

KikiCode распространяется под MIT. Копирайт апстрима `Copyright (c) 2025 opencode` сохранён в [LICENSE](LICENSE) вместе с `Copyright (c) 2025-2026 KikiCode contributors`; в [NOTICE](NOTICE) записана атрибуция апстрима.

KikiCode не связан с командой OpenCode и Anomaly Innovations и не одобрен ими.

Подробные заметки по реализации: [KIKICODE.md](KIKICODE.md).

<p align="center">
  <a href="https://github.com/kiki-koteyka/KikiCode">Репозиторий</a> ·
  <a href="https://github.com/kiki-koteyka/KikiCode/issues">Issues</a> ·
  <a href="KIKICODE.md">KIKICODE.md</a>
</p>
