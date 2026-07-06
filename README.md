# DEVSKIDKA

Веб-приложение для мониторинга цен на Wildberries, Ozon и Avito. Автоматический парсинг цен, отслеживание скидок, экспорт в Excel.

## Стек

**Frontend:**
- React 19 + TypeScript
- Vite (сборка)
- Tailwind CSS v4
- Lucide React (иконки)
- three.js + @react-three/fiber + @react-three/drei (3D визуализация)
- xlsx (экспорт в Excel)

**Backend:**
- Node.js + Express
- TypeScript (tsx для запуска)
- SQLite (better-sqlite3, WAL mode)
- WebSocket (ws) — live-обновления цен
- Puppeteer — парсинг маркетплейсов
- yookassa — платёжная система

**Инфраструктура:**
- Docker + docker-compose
- Chrome/Puppeteer для парсинга

## Быстрый старт

### 1. Установка зависимостей

```bash
npm install
```

### 2. Настройка окружения

Скопируйте `.env.example` в `.env`:

```bash
cp .env.example .env
```

Отредактируйте `.env`:

```env
# Обязательно!
JWT_SECRET=ваш_секретный_ключ_минимум_32_символа

# Порт (по умолчанию 3000)
PORT=3000

# YooKassa (для оплаты тарифов)
YOOKASSA_SHOP_ID=ваш_shop_id
YOOKASSA_SECRET_KEY=ваш_secret_key

# Автоматический прогон (run.js)
DEVSKIDKA_LOGIN=admin
DEVSKIDKA_PASSWORD=admin123
```

### 3. Запуск

**Режим разработки:**

```bash
npm run dev
```

Откройте http://localhost:3000

**Сборка + запуск:**

```bash
npm run build
npm start
```

**Автоматический прогон (парсинг + Excel):**

```bash
node run.js
```

Скрипт:
1. Запускает сервер
2. Авторизуется (admin/admin123 по умолчанию)
3. Парсит WB → Ozon → Avito
4. Собирает товары со скидками
5. Создаёт `devskidka_skidki_ГГГГ-ММ-ДД.xlsx`

### 4. Docker

```bash
docker-compose up -d
```

## Структура проекта

```
MarketPlace/
├── src/
│   ├── frontend/
│   │   ├── App.tsx              # SPA-роутер
│   │   ├── components/
│   │   │   ├── Layout.tsx       # Навбар + Footer
│   │   │   ├── FloatingProducts.tsx  # 3D визуализация
│   │   │   └── PaymentButton.tsx     # Кнопка оплаты YooKassa
│   │   └── pages/
│   │       ├── Landing.tsx      # Главная (hero + 3D cards)
│   │       ├── Login.tsx        # Вход
│   │       ├── Register.tsx     # Регистрация + капча
│   │       ├── Tariffs.tsx      # Тарифы (Free / Full)
│   │       ├── AppDashboard.tsx # Основной дашборд
│   │       └── Legal.tsx        # Юридическая информация
│   ├── server.ts                # Express, API, WebSocket, авторизация
│   ├── cache.ts                 # SQLite БД, функции
│   ├── config.ts                # Маркетплейсы, прокси
│   ├── index.ts                 # HTTP + WebSocket сервер
│   ├── types.ts                 # TypeScript типы
│   └── wb.ts / ozon.ts / avito.ts  # Парсеры маркетплейсов
├── run.js                       # Автопрогон (Puppeteer)
├── start.bat / start.ps1        # Build + запуск + прогон
├── Dockerfile / docker-compose.yml
├── .env / .env.example
├── package.json
├── vite.config.ts
└── tsconfig.json
```

## API эндпоинты

### Авторизация

| Метод | Путь | Описание |
|-------|------|----------|
| POST | `/api/auth/register` | Регистрация (login, password, captcha, captchaId) |
| POST | `/api/auth/login` | Вход (login, password) |
| POST | `/api/auth/logout` | Выход (требует JWT) |

### Данные

| Метод | Путь | Описание | Авторизация |
|-------|------|----------|-------------|
| GET | `/api/products` | Список товаров | JWT |
| GET | `/api/price-changes` | История изменений цен | JWT |
| GET | `/api/logs` | Логи парсинга | JWT |
| GET | `/api/captcha` | Получение капчи | Нет |
| POST | `/api/refresh` | Обновление маркетплейса | JWT |
| POST | `/api/parse` | Парсинг URL | JWT |
| POST | `/api/product` | Добавление товара | JWT |
| DELETE | `/api/product/:id` | Удаление товара | JWT |
| GET | `/api/db/rows` | Данные БД | JWT |

### WebSocket

`ws://localhost:3000` — live-обновления цен. Формат:

```json
{
  "type": "price_update",
  "data": {
    "marketplace": "wildberries",
    "name": "Товар",
    "price": "1 234 ₽",
    "oldPrice": "5 678 ₽",
    "link": "https://..."
  }
}
```

## Тарифы

### Free
- 5 дней бесплатно (стартует при регистрации)
- Все функции доступны
- 3 маркетплейса

### Full — 250₽/мес или 2500₽/год
- Оплата через YooKassa
- Все функции
- Экспорт в Excel
- Приоритетный парсинг

### Настройка оплаты

1. Зарегистрируйтесь в [YooKassa](https://yookassa.ru)
2. Получите Shop ID и Secret Key
3. Добавьте в `.env`:

```env
YOOKASSA_SHOP_ID=ваш_shop_id
YOOKASSA_SECRET_KEY=ваш_secret_key
```

4. Настройте webhook в личном кабинете YooKassa:
   - URL: `https://ваш-домен/api/yookassa/webhook`
   - Событие: `payment.succeeded`

## Безопасность

- JWT токены (7 дней), blacklist при logout
- Rate limiting: 10 попыток парсинга/мин, 5 попыток входа/15 мин
- Серверная капча при регистрации
- SSRF защита в парсерах
- Безопасные HTTP-заголовки
- `JWT_SECRET` обязателен (сервер не запускается без него)

## Парсинг

Парсинг работает через Puppeteer (headless Chrome). Каждый маркетплейс:

1. **Wildberries** — карточки товаров из каталога
2. **Ozon** — карточки товаров из каталога
3. **Avito** — объявления из категории

Ссылки на категории вводятся в поле на странице `/app.html`:

```
https://www.wildberries.ru/catalog/elektronika/monitory
https://www.ozon.ru/category/monitory-15502/
```

## Автопрогон (run.js)

Скрипт для автоматического прогона без участия пользователя:

```bash
node run.js
```

Требования:
- Сервер не запущен (скрипт запустит сам)
- Chrome установлен (Puppeteer скачает нужную версию)
- Доступ к localhost:3000

Настройка через переменные окружения:

```bash
set DEVSKIDKA_LOGIN=myuser
set DEVSKIDKA_PASSWORD=mypassword
node run.js
```

Результат: `devskidka_skidki_2025-07-06.xlsx`
