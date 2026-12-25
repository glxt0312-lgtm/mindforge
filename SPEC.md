# SPEC.md — MindForge: Agentic Knowledge & Skill Graph (Phase 1 MVP)

## 1. Цель проекта и границы Этапа 1

Локальное веб-приложение для ведения **независимых интерактивных графов знаний (Workspaces)**:
- **Skill RoadMap** — дерево профессиональных навыков (импорт из `.xlsx` с сохранением цветовой разметки статусов, фильтрация, верификация знаний агентом).
- **Research / Custom** — независимые пространства (например, под литобзор ВКР или отдельные учебные курсы), полностью изолированные друг от друга по `workspace_id`.

### Входит в Этап 1 (MVP)
1. Мульти-пространства (`workspaces`): создание, переключение, удаление, полная изоляция графов и сессий.
2. Импорт `RoadMap Примеров.xlsx` с парсингом иерархии (`Домен → Направление → Навык`) и ARGB-цветов статусов.
3. Интерактивный граф на **React Flow**: сворачивание/разворачивание веток (критично для ~450 узлов), фильтрация по статусам, поиск, ручное добавление/редактирование узлов и связей, рендер Markdown + LaTeX (`KaTeX`).
4. **Агент-экзаменатор** (3 режима: `blitz`, `feynman`, `cross_node`) с оценкой ответа, разбором пробелов и предложением обновить статус узла (+ флаг верификации).
5. Единый OpenAI-compatible LLM-клиент: переключение между локальной **Ollama** (RTX 4070, 8 GB VRAM) и облачным API (OpenAI / OpenRouter) через `.env`.
6. Логирование каждого вызова LLM в таблицу `agent_runs` + вкладка телеметрии в UI (модель, токены, латентность) и экспорт выбранной ветки в Markdown (`.md`).

### Не входит в Этап 1 (архитектурный задел на Этап 2)
- Авторазбор научных PDF-статей (Агент-архивариус).
- Локальные эмбеддинги (`embedding_blob` в БД заложить сейчас, генерацию — на Этапе 2).
- Интервальное повторение (SM-2) и обратный экспорт в `.xlsx`.

---

## 2. Стек и структура репозитория

Принцип: чистый модульный монолит без лишних абстракций, запуск локально двумя командами.

- **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLAlchemy 2.0 (или SQLModel) + SQLite, `openpyxl`, `openai` (SDK для OpenAI-compatible API), `pydantic-settings`, `pytest`.
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, `@xyflow/react` (React Flow v12), `@dagrejs/dagre` (автоукладка графа), `react-markdown` + `remark-math` + `rehype-katex` + `katex`, `lucide-react`.

```text
mindforge/
├── SPEC.md
├── devlog.md                  # Лог итераций/промптов/багов для tech-карты
├── .env.example
├── backend/
│   ├── pyproject.toml         # или requirements.txt
│   ├── app/
│   │   ├── main.py            # FastAPI app, CORS, роутеры
│   │   ├── config.py          # Pydantic Settings (.env)
│   │   ├── db.py              # SQLite engine & session
│   │   ├── models.py          # ORM-модели
│   │   ├── schemas.py         # Pydantic-схемы запросов/ответов
│   │   ├── routers/
│   │   │   ├── workspaces.py
│   │   │   ├── graph.py       # nodes, edges, markdown export
│   │   │   ├── imports.py     # xlsx importer
│   │   │   ├── examiner.py    # exam sessions & chat turns
│   │   │   └── telemetry.py   # agent_runs stats
│   │   └── services/
│   │       ├── xlsx_parser.py # детерминированный парсер RoadMap
│   │       ├── llm_client.py  # OpenAI-compatible wrapper + логирование в agent_runs
│   │       ├── examiner.py    # промпты, FSM экзамена, парсинг JSON-ответа
│   │       └── exporter.py    # выгрузка ветки в Obsidian-friendly Markdown
│   └── tests/
│       ├── test_xlsx_parser.py
│       └── test_api.py
└── frontend/
    ├── package.json
    └── src/
        ├── api/client.ts      # типизированный fetch-клиент
        ├── types/index.ts     # TS-типы, зеркальные schemas.py
        ├── components/
        │   ├── WorkspaceSidebar.tsx
        │   ├── GraphCanvas.tsx        # React Flow + Dagre layout + collapse
        │   ├── CustomNode.tsx         # узел с прогресс-баром / цветным бейджем
        │   ├── NodeInspector.tsx      # просмотр/редактирование узла + KaTeX
        │   ├── ExaminerPanel.tsx      # диалог с Экзаменатором + кнопка «Принять статус»
        │   └── TelemetryModal.tsx     # сводка токенов и вызовов для tech-карты
        └── App.tsx
```

### Переменные окружения (`.env.example`)
```env
DATABASE_URL=sqlite:///./mindforge.db
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen2.5:7b-instruct
LLM_TEMPERATURE=0.3
```

---

## 3. Схема базы данных (SQLite)

Все сущности графа и сессий строго привязаны к `workspace_id` с `ON DELETE CASCADE`.

```sql
CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,               -- UUID
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'custom', -- 'roadmap' | 'research' | 'custom'
    description TEXT DEFAULT '',
    settings_json TEXT DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE nodes (
    id TEXT PRIMARY KEY,               -- UUID
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES nodes(id) ON DELETE SET NULL,
    node_type TEXT NOT NULL DEFAULT 'skill',
    -- 'domain' | 'topic' | 'skill' | 'paper' | 'concept' | 'note'
    title TEXT NOT NULL,
    content_md TEXT DEFAULT '',        -- заметки, формулы LaTeX, разбор ошибок
    status TEXT NOT NULL DEFAULT 'unreviewed',
    -- 'unreviewed' | 'not_needed' | 'maybe_needed' | 'want_to_learn' | 'learning' | 'known'
    verified_status TEXT,              -- NULL | 'gap' | 'partial' | 'verified'
    verified_at TIMESTAMP,
    order_index INTEGER DEFAULT 0,     -- порядок сложности внутри колонки Excel
    position_x REAL,                   -- NULL = автоукладка на фронте
    position_y REAL,
    embedding_blob BLOB,               -- задел под Этап 2
    metadata_json TEXT DEFAULT '{}',   -- например: {"excel_cell": "O12", "is_custom": false}
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE edges (
    id TEXT PRIMARY KEY,               -- UUID
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    relation_type TEXT NOT NULL DEFAULT 'hierarchy',
    -- 'hierarchy' | 'prerequisite' | 'semantic' | 'contradiction'
    label TEXT DEFAULT ''
);

CREATE TABLE exam_sessions (
    id TEXT PRIMARY KEY,               -- UUID
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    node_ids_json TEXT NOT NULL,       -- JSON array of node UUIDs (1 или 2 для cross_node)
    mode TEXT NOT NULL,                -- 'blitz' | 'feynman' | 'cross_node'
    status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'completed'
    messages_json TEXT NOT NULL DEFAULT '[]', -- история [{"role", "content", "meta"}]
    score REAL,                        -- 0.0..1.0 после завершения
    suggested_status TEXT,             -- рекомендация агента для статуса узла
    gaps_md TEXT DEFAULT '',           -- резюме пробелов в Markdown
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP
);

CREATE TABLE agent_runs (
    id TEXT PRIMARY KEY,               -- UUID
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
    agent_name TEXT NOT NULL,          -- 'examiner_question' | 'examiner_eval' | ...
    model TEXT NOT NULL,
    prompt_tokens INTEGER DEFAULT 0,
    completion_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    latency_ms INTEGER DEFAULT 0,
    success BOOLEAN NOT NULL DEFAULT 1,
    error_text TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_nodes_workspace ON nodes(workspace_id);
CREATE INDEX idx_edges_workspace ON edges(workspace_id);
CREATE INDEX idx_runs_workspace ON agent_runs(workspace_id);
```

---

## 4. Спецификация парсера Excel (`RoadMap Примеров.xlsx`)

Парсер (`backend/app/services/xlsx_parser.py`) должен работать через `openpyxl.load_workbook(..., data_only=True)` с активным листом.

### Структура листа (1-based индексы Excel)
- **Строки 1–4:** заголовок, легенда и инструкции — пропускать.
- **Строка 5 (начиная с колонки `B`, индекс 2):** название **Домена** (`math`, `ai`, `dev`, `code`, `data`, `DS`, `DS/dev`, `data/dev`, `dev/product`, `tools`). Одинаковые домены в разных колонках объединяются в один узел типа `domain`.
- **Строка 6 (начиная с колонки `B`):** название **Направления** (`topic`), привязанного к своему `domain`.
  - Если ячейка пустая или обёрнута в угловые скобки `<...>` (например, колонка `AH`: `<можете добавить направления, которые интересны>`) — колонку **пропускать**.
- **Строки 7..max_row:** отдельные **Навыки** (`skill`), идущие сверху вниз по нарастанию сложности (`order_index = row - 7`).
  - Пустые ячейки и плейсхолдеры вида `<...>` (в файле встречаются 2 таких: `X11` и `AG25`) — **пропускать**.
  - Если строка навыка начинается со звёздочки `*`, записать `metadata_json["is_custom"] = true`.

### Маппинг ARGB-цветов заливки (`cell.fill`) в `node.status`
Извлекать цвет через:
```python
fill = cell.fill
rgb = fill.fgColor.rgb if (fill and fill.fill_type == "solid" and fill.fgColor and fill.fgColor.type == "rgb") else None
```

| ARGB из Excel | `status` в БД | Подпись в UI | Цвет бейджа (HEX) | Ожидаемо в тестовом файле |
| :--- | :--- | :--- | :--- | :--- |
| `FF00FF00` | `known` | Знаю | `#22C55E` | 53 |
| `FFFFFF00` | `learning` | Изучаю / знаю плохо | `#EAB308` | 38 |
| `FFFF9900` | `want_to_learn` | Хочу знать | `#F97316` | 27 |
| `FFA4C2F4` | `maybe_needed` | Может нужно | `#60A5FA` | 17 |
| `FFD9D9D9` | `not_needed` | Не нужно | `#9CA3AF` | 1 |
| `None` / `00000000` / `FFFFFFFF` / прочие | `unreviewed` | Не просмотрено | `#E5E7EB` | 313 *(без 2 плейсхолдеров)* |

### Построение рёбер при импорте
- `domain → topic` (`relation_type = "hierarchy"`).
- `topic → skill` (`relation_type = "hierarchy"`).
- Опционально (для отображения прогрессии внутри направления): сохранять `order_index`, но не рисовать 400 лишних рёбер `skill_i → skill_{i+1}`, чтобы граф оставался читаемым; порядок навыков отображается сверху вниз и в списке внутри карточки направления.

### Обязательный unit-тест (`backend/tests/test_xlsx_parser.py`)
На файле `RoadMap Примеров.xlsx` тест обязан проверить:
- `domains == 10`
- `topics == 32`
- `skills == 449` (451 непустых минус 2 плейсхолдера `<...>`)
- распределение статусов среди `skills`: `known=53`, `learning=38`, `want_to_learn=27`, `maybe_needed=17`, `not_needed=1`, `unreviewed=313`.

---

## 5. REST API контракт (`/api/...`)

### Workspaces
- `GET /api/workspaces` — список пространств (с агрегированной статистикой: всего узлов, % `known`).
- `POST /api/workspaces` — создать (`{name, type, description}`).
- `DELETE /api/workspaces/{workspace_id}` — удалить пространство каскадно.

### Imports & Export
- `POST /api/workspaces/{workspace_id}/import/xlsx` — `multipart/form-data` загрузка `.xlsx`, возвращает сводку `{domains, topics, skills, status_counts}`.
- `GET /api/workspaces/{workspace_id}/export/markdown?node_id=...` — экспорт всего пространства или выбранной ветки в чистый `.md` (с формулами и статусами).

### Graph (Nodes & Edges)
- `GET /api/workspaces/{workspace_id}/graph` — возвращает `{nodes: [...], edges: [...]}` (плюс вычисляемые `stats` для `domain`/`topic`: сколько дочерних узлов в каждом статусе).
- `POST /api/workspaces/{workspace_id}/nodes` — создать узел (и опционально ребро от `parent_id`).
- `PATCH /api/nodes/{node_id}` — обновить `title`, `content_md`, `status`, `verified_status`, `position_x/y`.
- `DELETE /api/nodes/{node_id}` — удалить узел.
- `POST /api/workspaces/{workspace_id}/edges` — создать связь (`source_id`, `target_id`, `relation_type`, `label`).
- `DELETE /api/edges/{edge_id}` — удалить связь.

### Examiner Agent
- `POST /api/examiner/sessions` — старт сессии:
  - Request: `{workspace_id, node_ids: [uuid] | [uuid1, uuid2], mode: "blitz" | "feynman" | "cross_node"}`
  - Response: объект `ExamSession` с первым вопросом агента.
- `POST /api/examiner/sessions/{session_id}/reply` — отправка ответа пользователя:
  - Request: `{answer: string}`
  - Response: обновлённый `ExamSession` (оценка шага, наводящий вопрос ИЛИ финальный вердикт со `score`, `suggested_status`, `gaps_md`).
- `POST /api/examiner/sessions/{session_id}/apply` — применить рекомендацию агента: обновить `status`, выставить `verified_status` + `verified_at` и дописать `gaps_md` в `content_md` узла (если есть пробелы).
- `GET /api/nodes/{node_id}/sessions` — история проверок конкретного узла.

### Telemetry (для tech-карты)
- `GET /api/telemetry/summary` — агрегация по `agent_runs`: всего вызовов, сумма `prompt_tokens` / `completion_tokens` / `total_tokens`, средняя латентность, разбивка по моделям и типам агентов + последние 50 записей.

---

## 6. Требования к интерфейсу (UX)

1. **Левая панель (240px):** список `Workspaces` + кнопка «+ Новое пространство» + кнопка «Импорт RoadMap (.xlsx)» + переключатель фильтров по статусам + поиск по названию узла + кнопка «Телеметрия / Токены».
2. **Центральный холст (React Flow):**
   - **Сворачивание веток (обязательно):** при открытии `roadmap`-пространства на ~450 узлов по умолчанию показаны только **10 доменов и 32 направления** (на каждом узле виден мини-прогрессбар освоения, например `4/17`). Клик по кнопке раскрытия на узле направления подгружает/показывает его навыки с перерасчётом раскладки через `dagre`.
   - При активном фильтре (например, выбран статус «Изучаю») автоматически раскрывать направления, в которых есть совпадения.
   - Мультивыделение двух узлов (`Shift + click`) активирует кнопку **«Проверить связь (Cross-Node)»**.
   - У узлов, прошедших проверку Экзаменатором (`verified_status == "verified"`), отображать маленькую галочку верификации рядом со статусом.
3. **Правая панель — Инспектор узла (400px, открывается по клику на узел):**
   - Вкладка **«Карточка»:** заголовок, переключатель статуса (6 значений), редактор Markdown-заметок с предпросмотром LaTeX (`KaTeX`), кнопка «Экспорт ветки в .md».
   - Вкладка **«Экзаменатор»:** выбор режима (`Блиц` / `Фейнман` / `Сравнение двух узлов`), живой чат проверки, в конце сессии — карточка результата (балл, список пробелов и кнопка **«Применить статус и сохранить разбор»**).

---

## 7. Агент-экзаменатор: логика и системные промпты

Все вызовы идут через `llm_client.py` с `response_format={"type": "json_object"}` (с fallback-парсером, который вырезает JSON из ```json ... ``` блока для совместимости с локальными моделями в Ollama). При ошибке парсинга JSON делать 1 автоматический retry с указанием ошибки валидации Pydantic.

### Контракт JSON-ответа агента
```json
{
  "step_feedback": "Краткая, честная оценка последнего ответа пользователя (или приветствие на 1-м шаге).",
  "next_question": "Следующий вопрос пользователю (или null, если сессия завершена).",
  "is_finished": false,
  "final_evaluation": {
    "score": 0.8,
    "verified_status": "verified",
    "suggested_node_status": "known",
    "gaps_md": "- Пробел 1...\n- Пробел 2..."
  }
}
```
*(Поле `final_evaluation` равно `null`, пока `is_finished == false`.)*

### Системный промпт — Режим `blitz` (3 вопроса)
```text
Ты строгий, но доброжелательный технический экзаменатор уровня Senior ML/CS.
Твоя задача — за 3 вопроса проверить реальное понимание навыка: "{node_title}" (контекст: {domain} / {topic}).
Заметки пользователя (если есть): "{content_md}".

Правила:
1. Задавай строго по ОДНОМУ вопросу за шаг.
2. Вопрос 1 — ключевая идея / зачем нужно. Вопрос 2 — краевой случай, ограничение или сравнение. Вопрос 3 — мини-практика или «что сломается, если...».
3. Не принимай общие фразы: если ответ поверхностный, прямо укажи, чего не хватило, и перейди к следующему вопросу.
4. После ответа на 3-й вопрос выставь is_finished=true и заполни final_evaluation:
   - score >= 0.75 -> verified_status="verified", suggested_node_status="known"
   - 0.4 <= score < 0.75 -> verified_status="partial", suggested_node_status="learning"
   - score < 0.4 -> verified_status="gap", suggested_node_status="learning" (или "want_to_learn")
5. Отвечай на русском языке. Формулы пиши в LaTeX ($...$). Возвращай СТРОГО валидный JSON по схеме.
```

### Системный промпт — Режим `feynman` (объяснение своими словами, до 3 итераций)
```text
Ты ментор-экзаменатор, использующий метод Фейнмана.
Тема проверки: "{node_title}" (контекст: {domain} / {topic}).

Правила:
1. На первом шаге попроси пользователя объяснить концепцию своими словами (механизм, интуицию и где применяется), без заученных определений.
2. Анализируй объяснение на логические скачки, подмену понятий и скрытые допущения.
3. НЕ выдавай сразу правильный ответ — задай 1–2 точных наводящих вопроса, которые проявят слабое место (максимум 2 раунда уточнений, затем завершай).
4. При завершении (is_finished=true) дай честную оценку (score 0..1), выпиши в gaps_md конкретные пробелы и 1–2 тезиса, как закрыть их.
5. Отвечай на русском языке, формулы в LaTeX ($...$). Возвращай СТРОГО валидный JSON по схеме.
```

### Системный промпт — Режим `cross_node` (связь двух узлов, 2 вопроса)
```text
Ты технический экзаменатор. Пользователь выбрал два узла на карте знаний:
Узел A: "{node_a_title}" ({node_a_context})
Узел B: "{node_b_title}" ({node_b_context})

Правила:
1. Сформулируй 2 последовательных вопроса на стыке этих тем: чем они концептуально различаются, как взаимодействуют или когда выбирать A вместо B.
2. Если темы напрямую не связаны, проверь способность найти общий математический/инженерный принцип или честно аргументировать отсутствие связи.
3. После 2-го ответа заверши сессию (is_finished=true) и заполни final_evaluation.
4. Отвечай на русском языке, формулы в LaTeX ($...$). Возвращай СТРОГО валидный JSON по схеме.
```

---

## 8. План реализации вертикальными срезами (для Codex)

Реализовывать строго по порядку — переходить к следующему срезу только после прохождения проверки текущего.

- **Срез 1 (Каркас + Workspaces + БД):**
  Инициализировать `backend/` (FastAPI + SQLite + DDL/ORM) и `frontend/` (Vite + React + Tailwind + React Flow). Реализовать CRUD для `workspaces` и `nodes/edges`, базовое переключение пространств в сайдбаре.
  *Проверка:* создаются 2 пространства («Skill RoadMap» и «ВКР»), узлы одного не видны в другом, данные переживают перезапуск сервера.

- **Срез 2 (Парсер Excel + Сворачиваемый граф):**
  Реализовать `xlsx_parser.py`, эндпоинт `/import/xlsx` и unit-тест `test_xlsx_parser.py`. На фронте подключить `dagre`, кастомные узлы с прогресс-барами, сворачивание направлений, фильтры по 6 статусам и `NodeInspector` с `KaTeX`.
  *Проверка:* `pytest` проходит с точными цифрами (`10 / 32 / 449` и точное совпадение цветов); граф плавно открывается в браузере без фризов.

- **Срез 3 (Агент-экзаменатор + Телеметрия + Markdown-экспорт):**
  Реализовать `llm_client.py` (с записью каждой попытки в `agent_runs`), `examiner.py` (3 режима + валидация JSON + retry), `ExaminerPanel.tsx`, `TelemetryModal.tsx` и экспорт ветки в `.md`.
  *Проверка:* успешная проверка реального узла через Ollama/API, обновление статуса + галочка верификации, появление строки с токенами в окне телеметрии, скачивание `.md`-файла с формулами.