# CardGen

**Фото товару → готова картка українською**: назва, опис, характеристики, SEO-title,
meta description, alt-тексти, FAQ і CSV-експорт.

React 19 + Vite (UI) та Express (API). Ключ Gemini живе тільки на сервері —
браузер його не бачить.

Ключовий принцип: **модель пише, але не вирішує**. Vision-модель описує лише те,
що видно на фото (з впевненістю для кожного поля), LLM пише текст тільки з цих
фактів, а детермінований валідатор відхиляє вигадані числа, бренди, матеріали й
занадто схожі описи. Якщо виправлення не вдалося — спрацьовує безпечний шаблон.

## Швидкий старт

```bash
cd mkr1/solution
npm install
cp .env.example .env        # вписати GEMINI_API_KEY (aistudio.google.com)

npm run dev                 # React (Vite) :5173, API :8000 (proxy /api)
```

Production:

```bash
npm run build
npm start                   # усе на http://127.0.0.1:8000
```

> Без ключа Gemini застосунок теж запускається: демо-сторінки `/demo/:stem`
> беруть готові картки з `fixtures/cards/`. Генерація нових карток потребує ключа.

## Скрипти

| Команда | Що робить |
|---|---|
| `npm run dev` | Vite + API одночасно (proxy `/api` → 8000) |
| `npm run build` / `npm start` | збірка React і запуск Express з `dist/` |
| `npm test` | 9 тестів валідатора й fallback (vitest) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run eval:gen` | згенерувати картки для 18 фото оцінки → `../evidence/cards` |
| `npm run eval` | метрики на ручній розмітці → `eval/results.csv`, `metrics.json` |
| `npm run eval:baseline` | наївний промпт для порівняння |
| `npm run gen:demo` | згенерувати картки для 6 демо-фото |

## API

| Метод | Шлях | Опис |
|---|---|---|
| POST | `/api/generate` | `multipart/form-data`, поле `photo` → картка |
| GET | `/api/demo/:stem` | готова картка з кешу або генерація для демо-фото |
| GET | `/api/photos` | список демо-фото |
| GET | `/photos/:file` | статика фото |
| GET | `/api/health` | статус і назва моделі |

## Як це працює

```
фото → vision (видимі атрибути + confidence)
     → copy (текст лише з фактів)
     → валідатор (довжини, бренди, числа, матеріали, схожість)
     → retry один раз → fallback (безпечний шаблон)
     → картка в UI + CSV
```

Правила валідатора (`shared/validate.ts`):

- довжини: title 30–90, опис 350–900, SEO 40–65, meta 130–175;
- заборонені фрази: «100%», «гарантія», «найкращий», «лікує» тощо;
- будь-яке число в тексті мусить бути у фактах;
- бренд — тільки якщо його видно на фото;
- матеріал — тільки якщо його видно (інакше поле не згадується);
- кожен токен характеристики мусить бути серед видимих фактів;
- Jaccard між описами ≤ 0.7 (щоб 100 карток не були одним текстом).

## Оцінка

Розмітка: `eval/labels.csv` (категорія, колір, стать, допустимі матеріали, бренд).
Результати: `eval/metrics.json`, `eval/results.csv`.

## Структура

```
src/                 React: main.tsx, App.tsx, pages/Home, pages/Result, styles.css
server/index.ts      Express: upload, generate, demo, статика dist
shared/
  types.ts           типи Attribute / Card / CardResult
  gemini.ts          клієнт Gemini (JSON-mode, retry, fallback-моделі)
  vision.ts          фото -> атрибути + confidence
  copywriter.ts      атрибути -> текст картки
  validate.ts        детерміновані перевірки + fallback
  pipeline.ts        оркестрація
  exportCsv.ts       CSV
fixtures/photos/     6 демо-фото (таблиця постачальника)
fixtures/cards/      6 демо-карток (офлайн-демо)
../evidence/eval_photos/  18 фото для оцінки (відкриті ліцензії)
../evidence/cards/   18 карток для оцінки
eval/                розмітка, генерація, метрики, baseline
tests/               vitest
```

## Обмеження

- Перевірено на 18 фото побутових товарів; інші категорії не тестувалися.
- Бренд може бути «прочитаний» моделлю з логотипа — потрібен OCR-крок для гарантії.
- Це чернеткар: фінальний текст варто вичитати перед публікацією.
- Великі фото не стискаються перед відправкою (можна додати `sharp`, якщо важлива ціна токенів).

## Дані

- **18 фото для оцінки** — з відкритими ліцензіями (Openverse), лежать у
  `../evidence/eval_photos/`, атрибуція в `fixtures/photos_source.csv`.
- **6 демо-фото** (`demo_*.jpg`) — з таблиці постачальника, яку використовує магазин:
  <https://docs.google.com/spreadsheets/d/1Z8H9Q8VeWz0_36wuJMj7KpiktvLsEqUWaSsWZ0NCRyw/edit?gid=628516242>.
  Артикули й прямі посилання — у `fixtures/photos_demo_source.csv`. Це чужі фото,
  вони потрапляють у публічний репозиторій лише як демонстраційні; для продакшену
  їх треба замінити на власні.
- Реальні фото магазину не публікуються: для них є `.gitignore` (`private/`, `data/`).
- Ключ API зберігається лише в `.env`.
