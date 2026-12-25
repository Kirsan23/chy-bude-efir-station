# Чи буде ефір? — станція

Програма для Windows до розширення Twitch **«Чи буде ефір?»**. Раз на хвилину вона читає заряд вашої зарядної станції
або ДБЖ, і глядачі бачать його в панелі під ефіром: скільки лишилося і чи вистачить до кінця стріму без світла.

**[Завантажити програму](https://github.com/Kirsan23/chy-bude-efir-station/releases/latest)** — файл
`chy-bude-efir-stanciya.exe`, Windows 10 або 11 (64-біт). Встановлювати нічого не треба.

> Для роботи потрібна версія розширення 0.0.2 або новіша — та, де в налаштуваннях є розділ «Заряд станції».

## Що підтримується

- **EcoFlow** — через офіційний API EcoFlow. Потрібні ваші ключі з [developer.ecoflow.com](https://developer.ecoflow.com);
  схвалення акаунта розробника може тривати кілька днів.
- **ДБЖ, підключений кабелем USB**, або батарея ноутбука — усе, що Windows показує як батарею.
- **Симулятор** — вигаданий заряд, щоб спробувати без станції.

Програма нова, і на справжній станції EcoFlow її ще не перевіряли. Якщо заряд не показується,
[напишіть нам](https://github.com/Kirsan23/chy-bude-efir-station/issues) модель станції і текст помилки. Ключі не надсилайте.

## Як підключити

1. Покладіть exe у постійну папку, наприклад у «Документи», і запустіть. У браузері відкриється сторінка програми.
2. Оберіть пристрій і натисніть «Зберегти». Угорі з’явиться заряд.
3. На Twitch відкрийте «Розширення» → «Чи буде ефір?» → «Налаштувати» → «Заряд станції» і натисніть «Отримати код».
4. Введіть код у програмі та натисніть «Підключити».
5. За бажанням увімкніть «Запускати разом з Windows».

Програма працює без вікна. Щоб знову відкрити її сторінку, запустіть exe ще раз.

**Windows попереджає про невідомого видавця?** Програма не має платного цифрового підпису, тому SmartScreen може
показати синє вікно: «Докладніше» → «Виконати в будь-якому разі». Контрольна сума SHA-256 файлу вказана на сторінці
релізу. Код відкритий, тож exe можна зібрати й самостійно.

## Що надсилається і що ні

- На сервер розширення йдуть лише заряд, час роботи та чи є живлення від мережі. Зберігається тільки останнє значення.
- Ключі EcoFlow лишаються на вашому комп’ютері, зашифровані засобами Windows для вашого облікового запису.
  Їх отримує тільки сам EcoFlow — у підписаному запиті, без Secret Key.
- Сторінка програми доступна лише з вашого комп’ютера: `http://127.0.0.1:47823/`.
- Програма перевіряє оновлення на GitHub під час запуску і кожні 6 годин та встановлює їх сама, звіривши SHA-256.

## Як видалити

У програмі натисніть «Відключити», зніміть «Запускати разом з Windows», натисніть «Закрити програму» і видаліть exe.
Налаштування лежать у папці `%APPDATA%\ChyBudeEfirStation` — її теж можна видалити.

## Зібрати самостійно

Потрібен Node.js 26 або новіший, Windows.

```
npm install
npm run build
```

Готовий файл з’явиться в `artifacts/station-app/`.

---

## In English

A Windows companion for the Twitch extension **“Чи буде ефір?”**, which tells viewers of Ukrainian streamers whether
a power outage will interrupt the stream. Once a minute the program reads the charge of an EcoFlow power station
(official API, your own keys) or of a USB UPS and sends the charge, the run time and whether mains power is on to the
extension's service. Station keys never leave the PC. The program updates itself from this repository's releases.
The code here is copied from the author's private project, so please open an issue rather than a pull request.

The exe contains [Node.js](https://github.com/nodejs/node), © Node.js contributors, distributed under
[its license](https://github.com/nodejs/node/blob/main/LICENSE).
