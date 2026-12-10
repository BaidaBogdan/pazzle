# 🧩 Пазли

Дитячі пазли з власних фотографій. PWA: працює в Chrome на Android-планшеті,
ставиться на головний екран, працює офлайн. Фото зберігаються тільки на пристрої
(IndexedDB) — нікуди не завантажуються.

## Локально

```bash
npm install
npm run dev        # http://localhost:5173 (і з планшета в тій самій Wi‑Fi: http://<IP-мака>:5173)
```

## Безкоштовний хостинг на GitHub Pages

1. Створи порожній репозиторій на GitHub (наприклад `pazzle`), запуш код у гілку `main`.
2. У репозиторії: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Кожен пуш у `main` збирає й публікує сайт на `https://<твій-логін>.github.io/pazzle/`.

## Встановлення на планшет

1. Відкрий адресу в Chrome на планшеті.
2. Меню ⋮ → **Додати на головний екран / Встановити застосунок**.
3. Запускай з іконки — повноекранно, без інтернету.

## Як користуватись

- **+** — додати фото з галереї планшета (можна кілька одразу).
- Довге натискання на фото — видалити.
- Зверху вкладки «🧩 Пазли» і «🎨 Розмальовки» — від них залежить, що відкриється по тапу на фото.
- Пазли: тап на фото → вибір кількості шматочків (2–20) → гра.
- Розмальовки: з фото автоматично робляться контури; 🪣 заливка, 🖌️ пензель, 🧽 гумка, ↩️ назад, 💾 зберегти PNG.
- 👁️ вмикає/вимикає блідий силует картинки на полі.
- Незавершена гра зберігається: на фото з’являється ▶, а на екрані вибору — зелена кнопка «продовжити».

Іконки згенеровані скриптом `node scripts/make-icons.mjs`.

## Розмальовки: звідки контури

Контури з фото малює нейромережа **Informative Drawings** (Caroline Chan, Frédo Durand,
Phillip Isola, 2022; [код і ліцензія MIT](https://github.com/carolineec/informative-drawings)),
конвертована в ONNX ([rocca/informative-drawings-line-art-onnx](https://huggingface.co/rocca/informative-drawings-line-art-onnx)).
Обличчя знаходить **UltraFace** ([Ultra-Light-Fast-Generic-Face-Detector-1MB](https://github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB), MIT;
ONNX з [onnx/models](https://github.com/onnx/models/tree/main/validated/vision/body_analysis/ultraface)) —
кожне обличчя промальовується окремо зблизька, щоб дитину було впізнати.
Модель (`public/models/lineart.onnx`, 17 МБ) працює прямо на планшеті через
[onnxruntime-web](https://github.com/microsoft/onnxruntime) (MIT): фото нікуди не відправляються.
Модель і рушій завантажуються при першому відкритті розмальовки і далі працюють офлайн.
