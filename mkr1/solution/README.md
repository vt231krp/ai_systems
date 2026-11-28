# CardGen

**Фото товару → готова картка українською**: назва, опис, характеристики, SEO-title,
meta description, alt-тексти, FAQ і CSV-експорт.

Ключовий принцип: **модель пише, але не вирішує**. Vision-модель описує лише те,
що видно на фото (з впевненістю для кожного поля), LLM пише текст тільки з цих
фактів, а детермінований валідатор відхиляє вигадані числа, бренди, матеріали й
занадто схожі описи. Якщо виправлення не вдалося — спрацьовує безпечний шаблон.

## Швидкий старт

```bash
cd mkr1/solution
uv sync
cp .env.example .env          # вписати GEMINI_API_KEY (aistudio.google.com)

# одна картка
uv run cardgen one fixtures/photos/backpack_02.jpg

# папка з фото -> CSV
uv run cardgen batch eval/set --out cards.csv

# веб-інтерфейс
uv run cardgen serve            # http://127.0.0.1:8000
```

Приклади: `--json`, `--offline` (працює на збережених картках, без мережі),
`--no-save`.

## Офлайн-режим

У `fixtures/cards/` лежать 18 уже згенерованих карток. Вони дають змогу
запустити рішення без API-ключа й без інтернету:

```bash
uv run cardgen one fixtures/photos/backpack_02.jpg --offline
```

## Як це працює

```
фото → vision (видимі атрибути + confidence)
     → copy (текст лише з фактів)
     → валідатор (довжини, бренди, числа, матеріали, схожість)
     → retry один раз → fallback (безпечний шаблон)
     → картка + CSV
```

Правила валідатора (`src/cardgen/validate.py`):

- довжини: title 30–90, опис 350–900, SEO 40–65, meta 130–175;
- заборонені фрази: «100%», «гарантія», «найкращий», «лікує» тощо;
- будь-яке число в тексті мусить бути у фактах;
- бренд — тільки якщо його видно на фото;
- матеріал — тільки якщо його видно (інакше поле не згадується);
- кожен токен характеристики мусить бути серед видимих фактів;
- Jaccard між описами ≤ 0.7 (щоб 100 карток не були одним текстом).

## Оцінка

```bash
uv run python eval/run_eval.py        # метрики на 18 розмічених фото
uv run python eval/baseline_naive.py  # baseline: один наївний промпт
uv run pytest -q                      # тести валідатора
```

Розмітка: `eval/labels.csv` (категорія, колір, стать, допустимі матеріали, бренд).
Результати: `eval/metrics.json`, `eval/results.csv`.

## Структура

```
src/cardgen/
  models.py       типи: Attribute, Attributes, Card, CardResult
  gemini.py       клієнт Gemini (JSON-mode, retry, fallback-моделі)
  vision.py       фото -> атрибути + confidence
  copywriter.py   атрибути -> текст картки
  validate.py     детерміновані перевірки + fallback
  pipeline.py     оркестрація
  export.py       CSV
  cli.py          one / batch / serve
  web.py          FastAPI + Jinja2
fixtures/photos/  18 фото з відкритими ліцензіями (атрибуція у photos_source.csv)
fixtures/cards/   згенеровані картки (офлайн-демо)
eval/             розмітка, метрики, baseline
tests/            pytest
```

## Обмеження

- Перевірено на 18 фото побутових товарів; інші категорії не тестувалися.
- Бренд може бути «прочитаний» моделлю з логотипа — потрібен OCR-крок для гарантії.
- Це чернеткар: фінальний текст варто вичитати перед публікацією.

## Дані

Усі фото в репозиторії — з відкритими ліцензіями (Openverse), атрибуція в
`fixtures/photos_source.csv`. Реальні фото магазину не публікуються: для них є
`.gitignore` (`private/`, `data/`). Ключ API зберігається лише в `.env`.
