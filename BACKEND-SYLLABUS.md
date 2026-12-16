# Памятка: бэк силлабус

## Что входит

React + Vite на фронтенде, Node.js 22+ и Fastify на сервере, PostgreSQL 16.
С базой доступны тестовый вход, хранение силлабусов и согласование по ролям.
ИИ-помощник использует Gemini или Anthropic; ключ хранится только на сервере.

## Быстрый старт через Docker

Скопируйте `.env.example` в `.env`. Для локальной проверки задайте:

```dotenv
NODE_ENV=development
AUTH_MODE=dev
APP_URL=http://localhost:3001
AI_PROVIDER=gemini
GEMINI_API_KEY=<ваш ключ>
```

Запустите Docker Desktop, затем из корня проекта:

```sh
docker compose up -d --build
docker compose exec app node dist/seed.js
```

Сайт и API: http://localhost:3001. Тестовый вход: http://localhost:3001/api/auth/dev.
В контейнере адрес БД задаёт Compose: хост `db`, база и пользователь `syllabus`.
Данные сохраняются в томе `pgdata`; `docker compose down` сохраняет том.
Для остановки используйте `docker compose down`, для просмотра логов — `docker compose logs -f app`.

## Локальная разработка через Node.js

Нужны Node.js 22+, npm и Docker Desktop либо собственная PostgreSQL 16.

```sh
npm ci
docker compose up -d db
```

В `.env` задайте дополнительно:

```dotenv
DATABASE_URL=postgres://syllabus:syllabus@localhost:5432/syllabus
APP_URL=http://localhost:5173
```

```sh
npm run db:seed
npm run dev
```

Фронтенд: http://localhost:5173, API: http://localhost:3001.
Vite проксирует `/api` на сервер. Миграции применяются при заполнении демо-данных
и автоматически при запуске сервера (`MIGRATE_ON_START=true`).
Отдельный запуск миграций: `npm run db:migrate`.

Чтобы работать на одном порту без Vite:

```sh
npm run build
npm run start:api
```

Для этого режима верните `APP_URL=http://localhost:3001`.

## Проверка после запуска

- `GET /api/health`: ожидаются `ok: true`, `database: true`, `authMode: "dev"`.
- `keyConfigured: true` означает, что ключ ИИ загружен; это не проверка его действительности у провайдера.
- На странице тестового входа выберите Иванову: должны отобразиться два демо-силлабуса.
- Демо-заполнение создаёт 7 пользователей, справочники и два силлабуса: черновик RU и документ EN на согласовании у кафедры.
- Документация API: http://localhost:3001/api/docs.
- Проверка типов: `npm run typecheck`. Сборка фронтенда: `npm run build`.
- Серверные тесты: `npm test`; нужна отдельная БД `syllabus_test` и корректный `TEST_DATABASE_URL`.

## Где искать код

| Папка | Назначение |
| --- | --- |
| `server/src/auth/` | Тестовый вход и OpenID Connect |
| `server/src/syllabi/` | Силлабусы, версии и согласование |
| `server/src/ai/` | ИИ-провайдеры и библиотечный каталог |
| `server/migrations/` | SQL-миграции |
| `server/src/cli/seed.ts` | Демо-данные |
| `workflow/` | Вход, список документов, сохранение на сервере |
| `shared/` | Общие типы и валидация |

Маршрут согласования по умолчанию: кафедра → ОУМР → директор
(`APPROVAL_ROUTE=department,umr,director`).

## Особенности текущей локальной проверки — 31 октября 2026

Сборка фронтенда прошла; проверены health API, тестовый вход под Ивановой,
чтение двух силлабусов из PostgreSQL и отображение списка в браузере без ошибок консоли.
Проверка типов сервера прошла. Серверные тесты на отдельной БД: 91 пройден, 1 пропущен (PDF требует LibreOffice).
Ключ Gemini загружен сервером; генерация у провайдера не проверялась.
В локальном запуске через Node PDF недоступен без LibreOffice (`pdf: false`).
Dockerfile по умолчанию устанавливает LibreOffice для PDF.

На текущем компьютере npm был установлен локально в `.local-tools`,
а PostgreSQL запущена на уже скачанном образе `pgvector/pgvector:0.8.5-pg16-trixie`
через локальный Compose override. Эти файлы специфичны для компьютера и в Git не входят;
для нового окружения используйте стандартные команды выше.

`.env`, ключи API, `node_modules`, сборки и `.local-tools` не публикуются.
Для рабочего сервера используйте `AUTH_MODE=oidc`, настройки университетского SSO,
собственный пароль PostgreSQL и `APP_URL` с публичным HTTPS-адресом; полный список — в `.env.example`.
