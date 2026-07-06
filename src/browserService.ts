import { chromium, Page } from 'playwright';
import { PARSER_CONFIG } from './config';
import { generateFingerprint, stealthInitScript, Fingerprint } from './stealth/fingerprint';
import { humanScroll, humanWaitAfterNavigation, humanWaitBeforeScroll } from './behavior/human';

const SYSTEM_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let browser: any = null;

export async function getBrowser() {
  if (browser && browser.isConnected()) {
    return browser;
  }
  if (browser) {
    await browser.close().catch(() => {});
    browser = null;
  }

  const hasSystemChrome = await checkFile(SYSTEM_CHROME);
  browser = await chromium.launch({
    ...(hasSystemChrome ? { channel: 'chrome' } : {}),
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-breakpad',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-domain-reliability',
      '--disable-sync',
      '--window-size=1920,1080',
    ],
  });

  return browser;
}

async function checkFile(p: string): Promise<boolean> {
  try {
    const fs = await import('fs');
    return fs.existsSync(p);
  } catch { return false; }
}

export async function newPage(): Promise<{ page: Page; fingerprint: Fingerprint }> {
  const b = await getBrowser();
  const fp = generateFingerprint();

  const context = await b.newContext({
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    userAgent: fp.userAgent,
    viewport: { width: fp.viewport.width, height: fp.viewport.height },
  });

  const page = await context.newPage();

  await page.addInitScript(stealthInitScript(fp));

  await page.setExtraHTTPHeaders({
    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br, zstd',
  });

  await new Promise(r => setTimeout(r, 1000 + Math.random() * 2000));

  return { page, fingerprint: fp };
}

export async function navigate(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: PARSER_CONFIG.navigationTimeout });
  } catch {
    // fallback: try shorter timeout
    await page.goto(url, { waitUntil: 'load', timeout: 15000 }).catch(() => {});
  }
  await humanWaitAfterNavigation();
}

export async function stealthScroll(page: Page): Promise<void> {
  await humanWaitBeforeScroll();
  await humanScroll(page, 'down');
  await new Promise(r => setTimeout(r, 500 + Math.random() * 1000));
  await humanScroll(page, 'up');
  await new Promise(r => setTimeout(r, 300 + Math.random() * 500));
  await humanScroll(page, 'down');
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close();
    browser = null;
  }
}

export async function closePage(page: Page): Promise<void> {
  await page.close();
}
