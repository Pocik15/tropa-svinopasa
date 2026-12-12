# Тропа свинопаса 3D

Казуальный 3D-квест от первого лица на **Vite + TypeScript + three.js**, упакованный в **настольное Windows-приложение (Electron)**.
История деревенского парня Пересвета: деревня → дорога → драка с бандитами → рынок и афера с купцом → погоня → ночной побег мимо сторожей.

## Как играть (десктопная версия)

- Готовый exe: `release\Tropa-Svinopasa-Portable.exe` — двойной клик, браузер не нужен.
- Ярлык «Тропа свинопаса 3D» на рабочем столе.
- Свежую exe после правок кода пересобирает команда `desktop` (см. ниже).

## Разработка

Node.js переносной, лежит прямо в проекте (`tools/node`) — ничего устанавливать в систему не нужно.

**Вариант 1:** двойной клик по `dev.cmd` — сервер разработки + браузер: `http://localhost:5173`

**Вариант 2 (вручную):**
```
cd D:\tropasvinopasa
tools\node\node-v22.14.0-win-x64\npm.cmd run dev
```

**Команды:**
```
npm run typecheck   # проверка типов TypeScript
npm run build       # веб-сборка в dist/
npm run app         # открыть игру в окне Electron (по dist/)
npm run desktop     # собрать новый portable .exe в release/
```

## Сборка exe

`npm run desktop` = vite build + electron-builder → `release\Tropa-Svinopasa-Portable.exe`.
Конфиг упаковки — `electron-builder.json`, окно приложения — `electron-main.cjs`.

## Структура

```
index.html            — страница игры
styles.css            — интерфейс (HUD, диалоги, панели)
src/
  main.ts             — ввод, диспетчер сцен, главный цикл
  core/
    audio.ts          — эффекты, 5 музыкальных тем, «болталка» персонажей
    textures.ts       — процедурные текстуры (canvas)
  world/
    factories.ts      — фабрики мешей (изба, NPC, телега, свиньи, сторожа...)
  game/
    state.ts          — рендерер, состояние, UI-ссылки, захват мыши
    dialogs-data.ts   — тексты диалогов (чистые данные)
    dialogs.ts        — движок диалогов с голосовыми блипами
    panels.ts         — выбор, финалы, провалы
    levels.ts         — построение сцен
    movement.ts       — ходьба, коллизии, прыжок (coyote time + буфер)
    ride.ts           — поездка на телеге
    fight.ts          — драка (свиньи приходят на помощь)
    market.ts         — торговля с купцом
    chase.ts          — погоня с мешками
    escape.ts         — побег мимо сторожей
    sayings.ts        — коллекционные поговорки
    hud.ts            — HUD
```

## Механики

- Выборы с последствиями (атаман и купец), экономика: продажа свиней, взятки сторожам (E)
- 4 варианта концовки + секрет за коллекционные поговорки
- Оценка S/A/B/C, рекорд в localStorage, Новая Игра+
- Процедурный саундтрек — своя тема для каждой сцены

## ������ � ����� (��������� ��������)

������� � OpenGameArt.org � ����� � `src/assets/`:
- TOWN 2, Market theme 1, King's Feast � CC0
- yoiyami core theme (������ ����) � CC0
- Relaxing (calm-loop) � CC0
- "It's Time To Run" (������) � CC-BY, ����� Alexandr Zhelanov (https://opengameart.org/content/mc-its-time-to-run)
- ����� ����� (meow, purr, kitten) � CC0
- ������� (crickets-oneloop), ����� (bird/birdNight), ��� ����� (crowd_shouting) � CC0
- ����-������� �� ������� � ������ ���� ��������� ����
