# OpenCode Status Light

<p align="center">
  <img src="assets/logo-horizontal.svg" alt="Status Light" width="310">
</p>

<p align="center">
  Компактный Wi-Fi-индикатор, который показывает состояние работы AI-агента.
</p>

<p align="center">
  <a href="https://github.com/SGKuksov/opencode-status-light-plugin/releases">
    <img src="https://img.shields.io/github/v/release/SGKuksov/opencode-status-light-plugin" alt="GitHub release">
  </a>
  &nbsp;·&nbsp;
  <strong>Сайт:</strong> ссылка будет добавлена
</p>

---

## Плагин OpenCode

Плагин связывает OpenCode V2 с Arduino OpenCode Status Light через USB Serial. Он отслеживает все сессии, доступные через поток событий OpenCode, и отправляет прошивке `WORKING`, `WAITING`, `ERROR`, `DONE` и `IDLE`.

## Требования

- OpenCode V2 с поддержкой серверных плагинов.
- Node.js 20 или новее.
- Arduino с прошивкой из корневой папки проекта.
- Доступ процесса OpenCode к последовательному порту.

Закройте Serial Monitor и `test_serial.py`: последовательный порт может быть открыт только одной программой одновременно.

## Установка

Добавьте опубликованный пакет и настройку `port` в глобальный `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-status-light-plugin",
      "options": {
        "port": "/dev/cu.usbserial-1320",
        "baudRate": 115200,
        "doneGraceMs": 1800
      }
    }
  ]
}
```

Для локальной разработки замените `package` на абсолютный путь к каталогу этого пакета. OpenCode перечитывает конфигурацию автоматически; при необходимости выполните `/reload`.

Найти имя порта можно командой:

```sh
ls /dev/cu.*
```

Укажите порт, соответствующий Arduino. Его имя может измениться при переподключении. Плагин намеренно не выбирает порт автоматически.

## Сопоставление состояний

- Запущенная сессия → `WORKING`.
- Ожидание разрешения → `WAITING`.
- Ошибка выполнения → `ERROR` не менее 1.8 секунды (так краткий переход в idle не скроет мигание), затем состояние остальных сессий.
- Успех последней активной сессии → `DONE` на 1.8 секунды, затем `IDLE`.
- При нескольких сессиях приоритет: `ERROR` → `WAITING` → `WORKING`.

На старте плагин открывает порт и устанавливает `IDLE`. Если порт не открылся, OpenCode продолжает работу, а подробность ошибки появляется в stderr/логе процесса.

## Разработка и тесты

```sh
npm install
npm test
```

Перед публикацией:

```sh
npm pack --dry-run
npm publish --access public
```

Перед `npm publish` проверьте доступность имени пакета, замените имя в `package.json` и README, если оно занято, и добавьте URL репозитория/авторов при необходимости.
