import { Page } from 'playwright';
import { Product, MarketplaceKey } from '../types';
import { MARKETPLACES, PARSER_CONFIG } from '../config';
import { navigate, stealthScroll } from '../browserService';
import { humanWaitBetweenActions } from '../behavior/human';

const BLOCK_TITLES = ['captcha', 'robot', 'подозрительн', 'почти готово', 'access denied', 'please wait'];

async function checkBlocked(page: Page): Promise<string | null> {
  const title = (await page.title()).toLowerCase();
  for (const kw of BLOCK_TITLES) {
    if (title.includes(kw)) return `страница "${title}"`;
  }

  // Check body content for block messages
  const bodyText = await page.evaluate(() => document.body.innerText.toLowerCase());
  const bodyKws = ['captcha', 'robot', 'подозрительн', 'почти готово', 'failed dramatically', 'что-то пошло не так'];
  for (const kw of bodyKws) {
    if (bodyText.includes(kw)) return `блокировка (${kw})`;
  }

  return null;
}

export async function parseMarketplace(
  page: Page,
  marketplace: MarketplaceKey,
  url: string
): Promise<Product[]> {
  const config = MARKETPLACES[marketplace];
  const baseUrl = `https://${config.domain}`;

  await navigate(page, url);

  const blockSignal = await checkBlocked(page);
  if (blockSignal) {
    throw new Error(
      `${config.name} заблокировал доступ: ${blockSignal}. Попробуйте другой URL или маркетплейс.`
    );
  }

  try {
    await page.waitForSelector(config.selectors.productCard, { timeout: 15000 });
  } catch {
    const title = await page.title();
    throw new Error(`Не найдены товары на странице. Заголовок: "${title}".`);
  }

  await stealthScroll(page);
  await humanWaitBetweenActions();

  const products: Product[] = await page.evaluate((opts) => {
    const cards = Array.from(document.querySelectorAll(opts.cardSel));
    const results: Product[] = [];
    const seen = new Set<string>();

    for (const card of cards) {
      if (results.length >= opts.maxProducts) break;

      const nameEl = card.querySelector(opts.nameSel) as HTMLElement | null;
      const priceEl = card.querySelector(opts.priceSel) as HTMLElement | null;
      const linkEl = card.querySelector(opts.linkSel) as HTMLAnchorElement | null;

      if (!nameEl || !priceEl) continue;

      let name = (nameEl.innerText || nameEl.textContent || '').trim();
      if (!name || name.length > 200 || seen.has(name)) continue;
      seen.add(name);

      let price = (priceEl.innerText || priceEl.textContent || '').trim().replace(/\s+/g, ' ');
      if (!price) continue;

      let link = '';
      if (linkEl) {
        link = linkEl.href || '';
        if (link && !link.startsWith('http')) {
          link = opts.baseUrl + link;
        }
      }

      results.push({
        name: name.substring(0, 200),
        price,
        link,
        marketplace: opts.mpName,
      });
    }

    return results;
  }, {
    cardSel: config.selectors.productCard,
    nameSel: config.selectors.name,
    priceSel: config.selectors.price,
    linkSel: config.selectors.link,
    baseUrl,
    mpName: config.name,
    maxProducts: PARSER_CONFIG.maxProducts,
  });

  return products;
}
