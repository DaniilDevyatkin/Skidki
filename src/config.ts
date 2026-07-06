import dotenv from 'dotenv';
dotenv.config();

export const PORT = parseInt(process.env.PORT || '3000', 10);

export const MARKETPLACES = {
  wildberries: {
    name: 'Wildberries',
    selectors: {
      productCard: '[data-nm-id], .product-card, .catalog-product, .product-card__link',
      name: '[class*="brand-name"], .product-card__name, .goods-name',
      price: '[class*="price"], .price__lower',
      link: '.product-card__link, .product-card__main, a[href*="/catalog/"]',
    },
    domain: 'wildberries.ru',
    note: 'Wildberries блокирует headless-браузеры. Используйте реальный профиль Chrome или резидентные прокси.',
  },
  ozon: {
    name: 'Ozon',
    selectors: {
      productCard: '[data-widget="searchResultsV2"] a, .tile-root, .product-card, [data-widget="catalogProduct"]',
      name: '.title, [data-widget="searchResultsV2"] a, .tile-name, .product-card__title',
      price: '.price, .product-card__price, [class*="price"]',
      link: 'a',
    },
    domain: 'ozon.ru',
  },
  avito: {
    name: 'Avito',
    selectors: {
      productCard: '[data-marker="item"]',
      name: 'a[data-marker="item-title"]',
      price: 'meta[itemprop="price"], [data-marker="item-price-value"], [data-marker="item-price"]',
      link: 'a[data-marker="item-title"]',
    },
    domain: 'avito.ru',
  },
};

export const URL_DOMAIN_MAP: { domain: string; key: keyof typeof MARKETPLACES }[] = [
  { domain: 'wildberries.ru', key: 'wildberries' },
  { domain: 'www.wildberries.ru', key: 'wildberries' },
  { domain: 'ozon.ru', key: 'ozon' },
  { domain: 'www.ozon.ru', key: 'ozon' },
  { domain: 'avito.ru', key: 'avito' },
  { domain: 'www.avito.ru', key: 'avito' },
];

export const PARSER_CONFIG = {
  minProducts: 5,
  maxProducts: 50,
  scrollDelayMs: 1500,
  navigationTimeout: 45000,
};

export const BROWSER_CONFIG = {
  engine: (process.env.BROWSER_ENGINE || 'firefox') as 'firefox' | 'chromium',
  headless: process.env.BROWSER_HEADLESS !== 'false',
};
