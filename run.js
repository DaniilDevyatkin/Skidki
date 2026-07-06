const puppeteer = require('puppeteer');
const XLSX = require('xlsx');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

const BASE = 'http://localhost:3000';
const LOGIN = process.env.DEVSKIDKA_LOGIN || 'admin';
const PASSWORD = process.env.DEVSKIDKA_PASSWORD || 'admin123';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpGet(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE);
    const opts = { hostname: url.hostname, port: url.port, path: url.pathname, headers };
    http.get(opts, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve([]); } });
    }).on('error', reject);
  });
}

async function waitForServer(maxWait = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    try {
      await httpGet('/api/captcha');
      return true;
    } catch {}
    await sleep(1000);
  }
  return false;
}

function waitForParsingDone(token, prevCount, maxWait = 900000) {
  return new Promise((resolve) => {
    const start = Date.now();
    let resolved = false;
    let lastLogCount = 0;
    const check = async () => {
      if (resolved) return;
      try {
        const logs = await httpGet('/api/logs', { Authorization: `Bearer ${token}` });
        const arr = Array.isArray(logs) ? logs : [];
        const newLogs = arr.slice(prevCount);

        if (arr.length !== lastLogCount) {
          const latest = arr.slice(-3);
          latest.forEach(l => console.log(`    [log] ${l.message}`));
          lastLogCount = arr.length;
        }

        const done = newLogs.some(l =>
          l.message.includes('Обновлено') ||
          l.message.includes('Нет товаров') ||
          (l.message.includes('ошибка') && !l.message.includes('Попытка'))
        );
        const parsing = newLogs.some(l =>
          l.message.includes('Попытка') ||
          l.message.includes('Парсинг') ||
          l.message.includes('Запуск')
        );
        if (done && !parsing) {
          resolved = true;
          return resolve(true);
        }
      } catch {}
      if (Date.now() - start > maxWait) {
        resolved = true;
        return resolve(false);
      }
      setTimeout(check, 5000);
    };
    check();
  });
}

async function main() {
  console.log('=== DEVSKIDKA Автоматический прогон ===\n');

  console.log('[0] Запуск сервера...');
  const server = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: path.resolve('.'),
    stdio: 'pipe',
    shell: true,
    env: { ...process.env, JWT_SECRET: 'devskidka_local_secret' },
  });
  server.stdout.on('data', (d) => {
    const msg = d.toString().trim();
    if (msg) console.log(`    [server] ${msg}`);
  });
  server.stderr.on('data', (d) => {
    const msg = d.toString().trim();
    if (msg) console.log(`    [server:err] ${msg}`);
  });

  console.log('Ожидание запуска сервера...');
  const serverUp = await waitForServer();
  if (!serverUp) {
    console.error('Сервер не запустился за 30 сек');
    server.kill();
    process.exit(1);
  }
  console.log('Сервер запущен!\n');

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const page = await browser.newPage();

  try {
    console.log('[1] Авторизация...');
    await page.goto(`${BASE}/login.html`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('input[type="text"]', { timeout: 10000 });
    await page.type('input[type="text"]', LOGIN);
    await page.type('input[type="password"]', PASSWORD);
    await page.click('button');
    await sleep(3000);

    let token = await page.evaluate(() => localStorage.getItem('token'));
    if (!token) {
      console.log('Пользователь не найден, регистрация...');
      await page.goto(`${BASE}/register.html`, { waitUntil: 'networkidle2' });
      await page.waitForSelector('input[type="text"]', { timeout: 10000 });
      await page.type('input[type="text"]', LOGIN);
      await page.type('input[type="password"]', PASSWORD);

      await sleep(1500);
      const captchaAnswer = await page.evaluate(() => {
        const spans = document.querySelectorAll('span');
        for (const s of spans) {
          const m = s.textContent.match(/(\d+)\s*\+\s*(\d+)/);
          if (m) return parseInt(m[1]) + parseInt(m[2]);
        }
        return 0;
      });
      const numInput = await page.$('input[type="number"]');
      if (numInput && captchaAnswer) await numInput.type(String(captchaAnswer));
      await sleep(500);

      const allBtns = await page.$$('button');
      for (const b of allBtns) {
        const txt = await page.evaluate(el => el.textContent, b);
        if (txt && txt.includes('Зарегистрироваться')) {
          await b.click();
          break;
        }
      }
      await sleep(4000);
      token = await page.evaluate(() => localStorage.getItem('token'));
    }

    if (!token) {
      console.error('Авторизация не удалась');
      await page.screenshot({ path: 'debug_login.png' });
      console.error('Скриншот: debug_login.png');
      await browser.close();
      server.kill();
      process.exit(1);
    }
    const user = await page.evaluate(() => localStorage.getItem('user'));
    console.log(`Авторизован как: ${user}\n`);

    console.log('[2] Переход на страницу приложения...');
    await page.goto(`${BASE}/app.html`, { waitUntil: 'networkidle2' });
    await sleep(2000);

    const logsInit = await httpGet('/api/logs', { Authorization: `Bearer ${token}` });
    const logsCount = Array.isArray(logsInit) ? logsInit.length : 0;
    console.log(`Текущих логов: ${logsCount}`);

    console.log('[3] Парсинг маркетплейсов...');
    const marketplaces = ['Wildberries', 'Ozon', 'Avito'];
    for (const mp of marketplaces) {
      console.log(`  Запуск ${mp}...`);
      const buttons = await page.$$('button');
      for (const b of buttons) {
        const text = await page.evaluate(el => el.textContent.trim(), b);
        if (text === mp) {
          await b.click();
          console.log(`  Кнопка "${mp}" нажата, ожидание...`);
          break;
        }
      }
      await sleep(10000);
    }

    console.log('Ожидание завершения парсинга (до 15 мин)...');
    const ok = await waitForParsingDone(token, logsCount);
    console.log(ok ? '\nПарсинг завершён!\n' : '\nТаймаут ожидания парсинга\n');

    console.log('[4] Получение данных о скидках...');
    const changes = await httpGet('/api/price-changes', { Authorization: `Bearer ${token}` });
    const decreased = Array.isArray(changes)
      ? changes.filter(c => c.discountAbs > 0)
      : [];

    console.log(`Найдено товаров со скидкой: ${decreased.length}`);

    if (decreased.length === 0) {
      console.log('Нет товаров со скидками. Файл не создан.');
      return;
    }

    const rows = decreased.map(c => ({
      'Товар': c.name,
      'Старая цена (₽)': parseInt(c.oldPrice.replace(/[^\d]/g, '')) || 0,
      'Новая цена (₽)': parseInt(c.newPrice.replace(/[^\d]/g, '')) || 0,
      'Скидка %': c.discountPct,
      'Скидка (₽)': c.discountAbs,
      'Маркетплейс': c.marketplace,
      'Ссылка': c.link,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 50 }, { wch: 15 }, { wch: 15 },
      { wch: 10 }, { wch: 12 }, { wch: 15 }, { wch: 60 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Скидки');

    const filename = `devskidka_skidki_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, filename);

    console.log(`\nФайл создан: ${path.resolve(filename)}`);
    console.log(`Всего товаров со скидкой: ${decreased.length}`);
    console.log('Готово!');
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
}

main().catch((e) => {
  console.error('Ошибка:', e.message);
  process.exit(1);
});
