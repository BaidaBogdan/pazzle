// Parents' window for the family cloud: create a family, connect a device, share the link.
import {
  cloudConfigured,
  getFamily,
  isMaker,
  joinLink,
  newFamilyCode,
  parseCode,
  setFamily,
  setMaker,
} from '../cloud';
import { sync, syncState } from '../sync';

export function openCloudDialog(onChange: () => void) {
  const wrap = document.createElement('div');
  wrap.className = 'dialog-wrap';
  wrap.innerHTML = `<div class="dialog" role="dialog"></div>`;
  const box = wrap.querySelector<HTMLDivElement>('.dialog')!;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => e.target === wrap && close());
  document.body.append(wrap);

  const render = () => {
    const family = getFamily();
    if (!cloudConfigured()) {
      box.innerHTML = `
        <h2>☁️ Сімейна хмара</h2>
        <p>Хмару ще не налаштовано для цього застосунку.</p>
        <div class="dlg-row"><button class="dlg-btn close">Закрити</button></div>`;
    } else if (!family) {
      box.innerHTML = `
        <h2>☁️ Сімейна хмара</h2>
        <p>Додавайте фото з телефона: він сам приготує розмальовки, а планшет отримає все готовим.</p>
        <p class="muted">Спершу створіть сім'ю на одному пристрої, а потім відкрийте її посилання на інших.</p>
        <div class="dlg-row">
          <button class="dlg-btn main create">Створити сім'ю</button>
          <button class="dlg-btn join">У мене є посилання</button>
        </div>
        <div class="dlg-row"><button class="dlg-btn close">Закрити</button></div>`;
    } else {
      const s = syncState();
      box.innerHTML = `
        <h2>☁️ Сімейна хмара</h2>
        <p>✅ Цей пристрій підключено. Фото й готові розмальовки синхронізуються самі.</p>
        <p class="muted">Щоб підключити інший пристрій, відкрийте на ньому це посилання:</p>
        <div class="link">${joinLink(family)}</div>
        <div class="dlg-row"><button class="dlg-btn main share">📤 Поділитися посиланням</button></div>
        <label class="dlg-check"><input type="checkbox" class="maker" ${isMaker() ? 'checked' : ''}>
          Цей пристрій готує розмальовки (нейронка). На слабкому планшеті вимкніть.</label>
        <p class="muted status">${s.error ?? s.text ?? ''}</p>
        <div class="dlg-row">
          <button class="dlg-btn now">🔄 Синхронізувати</button>
          <button class="dlg-btn leave">Відключити пристрій</button>
          <button class="dlg-btn close">Закрити</button>
        </div>
        <p class="muted small">Посилання — це ключ до ваших фото: надсилайте його лише своїм.</p>`;
    }
    box.querySelector('.close')?.addEventListener('click', close);
    box.querySelector('.create')?.addEventListener('click', () => {
      setFamily(newFamilyCode());
      sync().then(onChange);
      render();
    });
    box.querySelector('.join')?.addEventListener('click', () => {
      const text = prompt('Вставте посилання або код сім’ї:');
      if (!text) return;
      const code = parseCode(text);
      if (!code) return alert('Не схоже на посилання сім’ї. Скопіюйте його повністю.');
      setFamily(code);
      sync().then(onChange);
      render();
    });
    box.querySelector('.share')?.addEventListener('click', async () => {
      const url = joinLink(getFamily()!);
      try {
        if (navigator.share) await navigator.share({ title: 'Пазли — сімейна хмара', url });
        else {
          await navigator.clipboard.writeText(url);
          alert('Посилання скопійовано.');
        }
      } catch {
        /* share sheet closed */
      }
    });
    box.querySelector<HTMLInputElement>('.maker')?.addEventListener('change', (e) => {
      setMaker((e.target as HTMLInputElement).checked);
      sync();
    });
    box.querySelector('.now')?.addEventListener('click', () => sync().then(() => (onChange(), render())));
    box.querySelector('.leave')?.addEventListener('click', () => {
      if (!confirm('Відключити цей пристрій від сімейної хмари? Фото на ньому залишаться, але нові не прийдуть.')) return;
      setFamily(null);
      render();
    });
  };
  render();
}
