import { Product, MarketplaceKey } from '../types';

interface WbApiProduct {
  id: number;
  name: string;
  brand: string;
  rating: number;
  feedbacks: number;
  sizes: Array<{
    price?: {
      basic?: number;
      product?: number;
    };
  }>;
}

interface WbApiResponse {
  products?: WbApiProduct[];
  total?: number;
}

function normalizeQuery(url: string): string | null {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;

    // search links: ?search=... or ?text=...
    if (path.includes('search') || path.includes('seller')) {
      return parsed.searchParams.get('search') || parsed.searchParams.get('text');
    }

    // category links: /catalog/{slug}/catalog.aspx
    let match = path.match(/\/catalog\/([^/]+)\/catalog\.aspx/);
    if (match) return match[1];

    // category links without .aspx: /catalog/{slug} or /catalog/{slug}/
    match = path.match(/\/catalog\/([^/?#]+)/);
    if (match) return match[1];

    // search query from URL params even without 'search' in pathname
    const q = parsed.searchParams.get('search') || parsed.searchParams.get('text');
    if (q) return q;

    return null;
  } catch {
    return null;
  }
}

function buildApiUrl(query: string, page: number): string {
  const url = new URL('https://search.wb.ru/exactmatch/ru/common/v7/search');
  url.searchParams.set('appType', '1');
  url.searchParams.set('curr', 'rub');
  url.searchParams.set('dest', '-1257786');
  url.searchParams.set('query', query);
  url.searchParams.set('resultset', 'catalog');
  url.searchParams.set('sort', 'popular');
  url.searchParams.set('spp', '30');
  url.searchParams.set('page', String(page));
  return url.toString();
}

function extractPrice(product: WbApiProduct): string {
  const priceObj = product.sizes?.[0]?.price;
  if (!priceObj) return '';
  const price = priceObj.product || priceObj.basic || 0;
  if (price === 0) return '';
  const rubles = (price / 100).toLocaleString('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  return rubles;
}

const MAX_PRODUCTS = 100;

export async function parseWithApi(
  marketplace: MarketplaceKey,
  url: string
): Promise<Product[]> {
  const query = normalizeQuery(url);
  if (!query) {
    throw new Error('Не удалось извлечь поисковый запрос из ссылки WB');
  }

  const allProducts: Product[] = [];
  const seen = new Set<number>();

  for (let page = 1; page <= 20; page++) {
    if (allProducts.length >= MAX_PRODUCTS) break;

    const apiUrl = buildApiUrl(query, page);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    let res;
    try {
      res = await fetch(apiUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Referer': 'https://www.wildberries.ru/',
        },
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      if (page === 1) throw new Error(`API вернул статус ${res.status}`);
      break;
    }

    const data: WbApiResponse = await res.json() as WbApiResponse;
    const products = data.products || [];

    if (products.length === 0) break;

    for (const p of products) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);

      allProducts.push({
        name: p.name || 'Без названия',
        price: extractPrice(p),
        link: `https://www.wildberries.ru/catalog/${p.id}/detail.aspx`,
        marketplace: 'Wildberries',
        image: `https://images.wbstatic.net/c516x688/new/${String(p.id).slice(0, 4)}/${p.id}-1.jpg`,
        rating: p.rating || 0,
        feedbacks: p.feedbacks || 0,
        brand: p.brand || '',
      });

      if (allProducts.length >= MAX_PRODUCTS) break;
    }
  }

  return allProducts;
}
