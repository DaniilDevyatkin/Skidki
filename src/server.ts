import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { MARKETPLACES } from './config';
import { MarketplaceKey, ParseResult, Product, PriceChange, LogEntry } from './types';
import { parseWithApi } from './parsers/apiParser';
import { parseWithPython, refreshWithPython, addProductWithPython } from './parsers/pythonBridge';
import { getCached, overwriteIntoCache, getExistingLinks, getAllCached, updateProductByLink, getCategories, getAllRows, deleteRow, updateRow, addRow, getProductByLink, savePriceChange, getPriceChanges, createUser, getUserByLogin, updateUserPlan } from './cache';
import { createHash, timingSafeEqual } from 'crypto';

// Extend Request type
interface AuthRequest extends Request {
  user?: any;
  token?: string;
}

// YooKassa
const YooKassa = require('yookassa');

// === CRITICAL: JWT_SECRET must be set in env ===
if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET is not set in environment variables!');
  process.exit(1);
}
const JWT_SECRET = process.env.JWT_SECRET;

const YOOKASSA_SHOP_ID = process.env.YOOKASSA_SHOP_ID || '';
const YOOKASSA_SECRET_KEY = process.env.YOOKASSA_SECRET_KEY || '';
const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;

// === Token blacklist (for logout) ===
const tokenBlacklist = new Set<string>();

// === Rate limiting ===
const rateMap = new Map<string, number[]>();
const RATE_WINDOW = 60000;
const RATE_MAX_PARSE = 10;
const RATE_MAX_AUTH = 5;

// Clean up rateMap every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, hits] of rateMap) {
    const recent = hits.filter((t) => now - t < RATE_WINDOW);
    if (recent.length === 0) rateMap.delete(ip);
    else rateMap.set(ip, recent);
  }
}, 300000);

function checkRate(ip: string, max: number): boolean {
  const now = Date.now();
  const hits = rateMap.get(ip) || [];
  const recent = hits.filter((t) => now - t < RATE_WINDOW);
  if (recent.length >= max) return false;
  recent.push(now);
  rateMap.set(ip, recent);
  return true;
}

// === Login brute-force protection ===
const loginAttempts = new Map<string, number[]>();
const LOGIN_MAX = 5;
const LOGIN_WINDOW = 900000; // 15 min

function checkLoginRate(ip: string): boolean {
  const now = Date.now();
  const hits = loginAttempts.get(ip) || [];
  const recent = hits.filter((t) => now - t < LOGIN_WINDOW);
  if (recent.length >= LOGIN_MAX) return false;
  recent.push(now);
  loginAttempts.set(ip, recent);
  return true;
}

// === Parse queue — max 3 concurrent, max 10 queued ===
let parsingActive = 0;
const PARSE_MAX_CONCURRENT = 3;
const PARSE_MAX_QUEUE = 10;
const parseQueue: (() => void)[] = [];

function parseQueuePush(fn: () => void): boolean {
  if (parsingActive < PARSE_MAX_CONCURRENT) {
    parsingActive++;
    fn();
    return true;
  }
  if (parseQueue.length >= PARSE_MAX_QUEUE) return false;
  parseQueue.push(fn);
  return true;
}

function parseQueueDone() {
  parsingActive--;
  if (parseQueue.length > 0) {
    parsingActive++;
    parseQueue.shift()!();
  }
}

// === URL validation — prevent SSRF ===
const ALLOWED_DOMAINS = ['wildberries.ru', 'ozon.ru', 'avito.ru'];

function isValidMarketplaceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    // Check for SSRF patterns
    if (parsed.hostname.includes('@') || parsed.hostname.includes('\\')) return false;
    if (parsed.hostname.match(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/)) return false;
    // Check domain
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_DOMAINS.some((d) => host === d || host.endsWith('.' + d));
  } catch {
    return false;
  }
}

function urlHash(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16);
}

function detectMarketplace(url: string): MarketplaceKey | null {
  try {
    const parsed = new URL(url);
    for (const domain of ['wildberries.ru', 'www.wildberries.ru']) {
      if (parsed.hostname === domain || parsed.hostname.endsWith('.' + domain)) return 'wildberries';
    }
    for (const domain of ['ozon.ru', 'www.ozon.ru']) {
      if (parsed.hostname === domain || parsed.hostname.endsWith('.' + domain)) return 'ozon';
    }
    for (const domain of ['avito.ru', 'www.avito.ru']) {
      if (parsed.hostname === domain || parsed.hostname.endsWith('.' + domain)) return 'avito';
    }
  } catch {}
  return null;
}

function extractCategory(url: string): string {
  try {
    const path = new URL(url).pathname;
    let m = path.match(/\/catalog\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    m = path.match(/\/category\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    if (path.includes('search') || path.includes('seller')) return 'Поиск';
    const segs = path.split('/').filter(Boolean);
    if (segs.length) return decodeURIComponent(segs[segs.length - 1].replace(/\.\w+$/, ''));
  } catch {}
  return '';
}

// === Sanitize error messages ===
function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : 'Неизвестная ошибка';
  // Remove file paths, system info
  return msg
    .replace(/[A-Z]:\\[^\s"']+/g, '[path]')
    .replace(/\/[^\s"']+/g, '[path]')
    .replace(/node_modules[^\s"']*/g, '[module]')
    .slice(0, 200);
}

// Log storage
const logs: LogEntry[] = [];
const MAX_LOGS = 500;

function addLog(message: string, type: LogEntry['type'] = 'info'): void {
  logs.push({ timestamp: new Date().toISOString(), message, type });
  if (logs.length > MAX_LOGS) logs.splice(0, logs.length - MAX_LOGS);
}

function productKey(p: Product): string {
  return (p.name + '|||' + p.link).toLowerCase().trim();
}

function priceKey(price: string): string {
  return (price || '').replace(/[^\d,.]/g, '');
}

function detectPriceChanges(
  oldProducts: Product[],
  newProducts: Product[]
): PriceChange[] {
  const oldMap = new Map(oldProducts.map(p => [productKey(p), p]));
  const changes: PriceChange[] = [];

  for (const np of newProducts) {
    const op = oldMap.get(productKey(np));
    if (op && op.price !== '' && np.price !== '') {
      const oldNum = parseFloat(priceKey(op.price));
      const newNum = parseFloat(priceKey(np.price));
      if (!isNaN(oldNum) && !isNaN(newNum) && oldNum !== newNum) {
        const discountPct = oldNum > 0 ? Math.round(((oldNum - newNum) / oldNum) * 100) : 0;
        const discountAbs = Math.round(oldNum - newNum);
        if (discountAbs <= 0) continue;
        changes.push({
          name: np.name,
          link: np.link,
          oldPrice: op.price,
          newPrice: np.price,
          discountPct,
          discountAbs,
          marketplace: np.marketplace,
          detectedAt: new Date().toISOString(),
        });
      }
    }
  }

  return changes;
}

export function createApp(): { app: express.Application; wss: WebSocketServer } {
  const app = express();
  const wss = new WebSocketServer({ noServer: true });

  app.use(express.json());

  // === Security headers ===
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Rate limiting middleware
  app.use((req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || '';
    if (req.path.startsWith('/api/parse') || req.path.startsWith('/api/refresh')) {
      if (!checkRate(ip, RATE_MAX_PARSE)) {
        res.status(429).json({ error: 'Слишком много запросов. Подождите минуту.' });
        return;
      }
    }
    if (req.path.startsWith('/api/auth/login') || req.path.startsWith('/api/auth/register')) {
      if (!checkRate(ip, RATE_MAX_AUTH)) {
        res.status(429).json({ error: 'Слишком много попыток. Подождите 15 минут.' });
        return;
      }
    }
    next();
  });

  // Auth middleware
  function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Не авторизован' });
      return;
    }
    const token = auth.slice(7);
    if (tokenBlacklist.has(token)) {
      res.status(401).json({ error: 'Токен отозван' });
      return;
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET) as any;
      req.user = payload;
      req.token = token;
      next();
    } catch {
      res.status(401).json({ error: 'Токен недействителен' });
    }
  }

  // Serve Vite build (React app)
  app.use(express.static(path.join(__dirname, '..', 'dist', 'public')));

  // === Captcha storage (server-side) ===
  const captchaStore = new Map<string, { a: number; b: number; expires: number }>();

  app.get('/api/captcha', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || '';
    const a = Math.floor(Math.random() * 20) + 1;
    const b = Math.floor(Math.random() * 20) + 1;
    const id = createHash('sha256').update(`${ip}-${Date.now()}`).digest('hex').slice(0, 16);
    captchaStore.set(id, { a, b, expires: Date.now() + 300000 });
    res.json({ id, a, b });
  });

  // === Parse ===
  app.post('/api/parse', requireAuth, (req, res) => {
    const { url } = req.body as { url: string };

    if (!url || url.trim().length === 0) {
      res.status(400).json({ error: 'Вставьте ссылку на категорию маркетплейса' });
      return;
    }

    const trimmedUrl = url.trim();

    if (!isValidMarketplaceUrl(trimmedUrl)) {
      res.status(400).json({ error: 'Недопустимый URL. Разрешены: wildberries.ru, ozon.ru, avito.ru' });
      return;
    }

    const marketplaceKey = detectMarketplace(trimmedUrl);

    if (!marketplaceKey) {
      res.status(400).json({
        error: 'Не удалось определить маркетплейс',
      });
      return;
    }

    const queued = parseQueuePush(async () => {
      try {
        addLog(`Пользователь запустил обновление товаров — ${MARKETPLACES[marketplaceKey].name}`);

        const result: ParseResult = {
          marketplace: MARKETPLACES[marketplaceKey].name,
          marketplaceKey,
          url: trimmedUrl,
          products: [],
        };

        const cacheKey = urlHash(trimmedUrl);
        const currentCategory = extractCategory(trimmedUrl);

        const cacheBefore = getCached(cacheKey) || [];

        let allFreshProducts: Product[] = [];
        const MAX_RERUNS = 5;
        const MAX_PRODUCTS = 100;

        for (let attempt = 0; attempt < MAX_RERUNS; attempt++) {
          const skipLinks = getExistingLinks(cacheKey);
          let batch: Product[] = [];

          if (marketplaceKey === 'wildberries') {
            try {
              batch = await parseWithApi(marketplaceKey, trimmedUrl);
            } catch (apiErr) {
              addLog(`API Wildberries недоступен, запуск Chrome`, 'error');
              batch = [];
            }
            if (batch.length === 0) {
              batch = await parseWithPython(marketplaceKey, trimmedUrl, skipLinks);
            }
          } else {
            batch = await parseWithPython(marketplaceKey, trimmedUrl, skipLinks);
          }

          for (const p of batch) p.category = currentCategory;

          const updated = overwriteIntoCache(cacheKey, batch);
          allFreshProducts = updated;

          if (batch.length > 0) {
            broadcast('products', { products: batch, total: updated.length });
          }

          addLog(`Попытка ${attempt + 1}: получено ${batch.length} новых, всего в кэше ${updated.length}`);

          if (updated.length >= MAX_PRODUCTS || batch.length === 0) break;

          if (attempt < MAX_RERUNS - 1) {
            addLog(`Набрано ${updated.length}/${MAX_PRODUCTS}, повторный парсинг…`);
          }
        }

        const priceChanges = detectPriceChanges(cacheBefore, allFreshProducts);
        if (priceChanges.length > 0) {
          addLog(`Обнаружено ${priceChanges.length} изменений цен`, 'success');
        }

        result.products = allFreshProducts;
        result.totalCached = allFreshProducts.length;
        result.priceChanges = priceChanges;
        res.json(result);
      } catch (err) {
        addLog(`Ошибка парсинга`, 'error');
        const cacheKey2 = urlHash(trimmedUrl);
        const cached = getCached(cacheKey2);
        res.json({ error: 'Ошибка парсинга', products: cached || [], totalCached: cached?.length || 0 });
      } finally {
        parseQueueDone();
      }
    });

    if (!queued) {
      res.status(429).json({ error: 'Очередь парсинга заполнена. Попробуйте позже.' });
    }
  });

  // === Refresh ===
  app.post('/api/refresh', requireAuth, async (req, res) => {
    try {
      const { marketplace } = (req.body || {}) as { marketplace?: string };
      let allProducts = getAllCached();
      if (!allProducts || allProducts.length === 0) {
        res.json({ error: 'Нет товаров в БД', products: [] });
        return;
      }
      if (marketplace) {
        allProducts = allProducts.filter(p => p.marketplace && p.marketplace.toLowerCase() === marketplace.toLowerCase());
      }
      if (allProducts.length === 0) {
        res.json({ error: `Нет товаров ${marketplace}`, products: [] });
        return;
      }

      addLog(`Обновление ${allProducts.length} товаров — ${marketplace || 'все'}`);

      const refreshed = await refreshWithPython(allProducts);

      for (const rp of refreshed) {
        updateProductByLink(rp.link, rp.price, rp.rating || 0);
      }

      const allUpdated = getAllCached();
      broadcast('products', { products: allUpdated, total: allUpdated.length });

      addLog(`Обновлено ${refreshed.length} товаров`, 'success');
      res.json({ products: allUpdated, total: allUpdated.length });
    } catch (err) {
      addLog(`Ошибка обновления: ${sanitizeError(err)}`, 'error');
      res.status(500).json({ error: 'Ошибка обновления' });
    }
  });

  // === Add product ===
  app.post('/api/products/add', requireAuth, async (req, res) => {
    try {
      const { url, category } = req.body as { url?: string; category?: string };
      if (!url) { res.status(400).json({ error: 'url required' }); return; }

      const trimmedUrl = url.trim();
      if (!isValidMarketplaceUrl(trimmedUrl)) {
        res.status(400).json({ error: 'Недопустимый URL. Разрешены: wildberries.ru, ozon.ru, avito.ru' });
        return;
      }

      const existing = getProductByLink(trimmedUrl);
      if (existing) {
        res.json({ product: existing, ok: true, message: 'Товар уже в базе' });
        return;
      }

      addLog(`Добавление товара: ${trimmedUrl}`);

      const result = await addProductWithPython(trimmedUrl);

      if (result && result.name) {
        addLog(`Добавлен: ${result.name}`, 'success');
        const allProducts = getAllCached();
        broadcast('product-added', { product: result, total: allProducts.length });
        res.json({ product: result, ok: true });
      } else {
        res.status(400).json({ error: 'Не удалось добавить товар' });
      }
    } catch (err) {
      addLog(`Ошибка добавления: ${sanitizeError(err)}`, 'error');
      res.status(500).json({ error: 'Ошибка добавления товара' });
    }
  });

  app.get('/api/categories', requireAuth, (_req, res) => {
    res.json(getCategories());
  });

  app.get('/api/products', requireAuth, (req, res) => {
    try {
      const search = (req.query.search as string) || '';
      const sort = (req.query.sort as string) || '';
      let products = getAllCached();

      if (search) {
        const q = search.toLowerCase();
        products = products.filter(p =>
          (p.name && p.name.toLowerCase().includes(q)) ||
          (p.link && p.link.toLowerCase().includes(q))
        );
      }

      if (sort === 'asc' || sort === 'desc') {
        products = [...products].sort((a, b) => {
          const parsePrice = (p: string) => parseFloat((p || '').replace(/[^\d,.]/g, '').replace(',', '.')) || 0;
          const diff = parsePrice(a.price) - parsePrice(b.price);
          return sort === 'asc' ? diff : -diff;
        });
      }

      res.json({ products, total: products.length });
    } catch (err) {
      res.json({ products: [], total: 0 });
    }
  });

  // === Auth ===
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { login, password, captcha, captchaId } = req.body;
      if (!login || login.length < 3) { res.status(400).json({ error: 'Логин минимум 3 символа' }); return; }
      if (!password || password.length < 6) { res.status(400).json({ error: 'Пароль минимум 6 символов' }); return; }

      // Server-side captcha verification
      if (!captchaId || typeof captcha !== 'number') {
        res.status(400).json({ error: 'Решите капчу' }); return;
      }
      const cap = captchaStore.get(captchaId);
      if (!cap || cap.expires < Date.now()) {
        res.status(400).json({ error: 'Капча истекла, обновите страницу' }); return;
      }
      captchaStore.delete(captchaId);
      if (captcha !== cap.a + cap.b) {
        res.status(400).json({ error: 'Неверный ответ на капчу' }); return;
      }

      const existing = getUserByLogin(login);
      if (existing) { res.status(400).json({ error: 'Логин уже занят' }); return; }
      const hash = await bcrypt.hash(password, 12);
      const userId = createUser(login, hash);
      const token = jwt.sign({ id: userId, login }, JWT_SECRET, { expiresIn: '7d' });
      addLog(`Новая регистрация: ${login}`, 'success');
      const user = getUserByLogin(login);
      res.json({ token, user: login, plan: user?.plan, planFrom: user?.plan_from, planUntil: user?.plan_until, ok: true });
    } catch (err) {
      res.status(500).json({ error: 'Ошибка регистрации' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { login, password } = req.body;
      if (!login || !password) { res.status(400).json({ error: 'Заполните все поля' }); return; }

      const ip = req.ip || req.socket.remoteAddress || '';
      if (!checkLoginRate(ip)) {
        res.status(429).json({ error: 'Слишком много попыток входа. Попробуйте через 15 минут.' }); return;
      }

      const user = getUserByLogin(login);
      if (!user) { res.status(400).json({ error: 'Неверный логин или пароль' }); return; }
      const ok = await bcrypt.compare(password, user.password);
      if (!ok) { res.status(400).json({ error: 'Неверный логин или пароль' }); return; }
      const token = jwt.sign({ id: user.id, login: user.login }, JWT_SECRET, { expiresIn: '7d' });
      res.json({ token, user: user.login, plan: user.plan, planFrom: user.plan_from, planUntil: user.plan_until, ok: true });
    } catch (err) {
      res.status(500).json({ error: 'Ошибка авторизации' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
    try {
      const user = getUserByLogin(req.user.login);
      if (!user) { res.status(401).json({ error: 'Пользователь не найден' }); return; }
      res.json({ login: user.login, plan: user.plan, planFrom: user.plan_from, planUntil: user.plan_until, createdAt: user.created_at });
    } catch {
      res.status(401).json({ error: 'Токен недействителен' });
    }
  });

  // === Logout (token blacklist) ===
  app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res: Response) => {
    tokenBlacklist.add(req.token!);
    if (tokenBlacklist.size > 10000) {
      // Prevent memory leak — clear old tokens (simplified)
      const arr = Array.from(tokenBlacklist);
      arr.slice(0, 5000).forEach((t) => tokenBlacklist.delete(t));
    }
    res.json({ ok: true });
  });

  // === PAYMENT (YooKassa) ===
  app.post('/api/pay/create', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const user = getUserByLogin(req.user.login);
      if (!user) { res.status(401).json({ error: 'Пользователь не найден' }); return; }

      const { plan, period } = req.body;
      const amount = period === 'year' ? 2500 : 250;
      const days = period === 'year' ? 365 : 30;

      // Require YooKassa in production
      if (!YOOKASSA_SHOP_ID || !YOOKASSA_SECRET_KEY) {
        res.status(500).json({ error: 'Оплата не настроена. Обратитесь к администратору.' });
        return;
      }

      const idempotenceKey = createHash('sha256').update(`${user.id}-${Date.now()}`).digest('hex');
      const checkout = new YooKassa({ shopId: YOOKASSA_SHOP_ID, secretKey: YOOKASSA_SECRET_KEY });

      const payment = await checkout.createPayment({
        amount: { value: amount.toFixed(2), currency: 'RUB' },
        confirmation: { type: 'redirect', return_url: `${BASE_URL}/app.html` },
        capture: true,
        description: `DEVSKIDKA Full (${period === 'year' ? '1 год' : '1 месяц'})`,
        metadata: { userId: user.id, login: user.login, period, days: String(days) },
      }, idempotenceKey);

      addLog(`Создан платёж ${payment.id} для ${user.login}: ${amount} ₽`, 'info');
      res.json({ status: 'pending', confirmationUrl: payment.confirmation.confirmation_url, paymentId: payment.id });
    } catch (err: any) {
      addLog(`Ошибка создания платежа`, 'error');
      res.status(500).json({ error: 'Ошибка создания платежа' });
    }
  });

  // YooKassa webhook with signature verification
  app.post('/api/pay/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    try {
      if (!YOOKASSA_SHOP_ID || !YOOKASSA_SECRET_KEY) { res.status(200).send('ok'); return; }

      // Verify signature
      const signature = req.headers['x-shop-signature'] as string;
      if (!signature) { res.status(400).send('no signature'); return; }

      const body = req.body.toString();
      const expectedSig = createHash('sha256').update(body + YOOKASSA_SECRET_KEY).digest('hex');

      // Timing-safe comparison
      const sigBuf = Buffer.from(signature, 'hex');
      const expectedBuf = Buffer.from(expectedSig, 'hex');
      if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
        addLog('Webhook signature mismatch — potential attack', 'error');
        res.status(403).send('invalid signature');
        return;
      }

      const event = JSON.parse(body);
      if (event.event === 'payment.succeeded') {
        const payment = event.object;
        const meta = payment.metadata;
        if (meta?.userId && meta?.days) {
          const until = new Date(Date.now() + parseInt(meta.days) * 86400000).toISOString();
          updateUserPlan(parseInt(meta.userId), 'full', until);
          addLog(`Оплата подтверждена: ${meta.login} → Full до ${until}`, 'success');
        }
      }
      res.status(200).send('ok');
    } catch (err) {
      addLog('Webhook error', 'error');
      res.status(200).send('ok');
    }
  });

  app.get('/api/logs', requireAuth, (_req, res) => {
    res.json(logs.slice(-100));
  });

  app.get('/api/price-changes', requireAuth, (_req, res) => {
    try {
      res.json(getPriceChanges());
    } catch (err) {
      res.json([]);
    }
  });

  // === DB management UI ===
  app.get('/api/db/rows', requireAuth, (_req, res) => {
    res.json(getAllRows());
  });

  app.delete('/api/db/rows/:id', requireAuth, (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) { res.status(400).json({ error: 'Invalid id' }); return; }
    deleteRow(id);
    res.json({ ok: true });
  });

  app.put('/api/db/rows/:id', requireAuth, (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) { res.status(400).json({ error: 'Invalid id' }); return; }
    const { name, price, link, marketplace, rating, category } = req.body;
    // Validate link if provided
    if (link && !isValidMarketplaceUrl(link)) {
      res.status(400).json({ error: 'Недопустимый URL ссылки' }); return;
    }
    updateRow(id, { name, price, link, marketplace, rating: rating || 0, category: category || '' });
    res.json({ ok: true });
  });

  app.post('/api/db/rows', requireAuth, (req, res) => {
    const { name, price, link, marketplace, rating, category } = req.body;
    if (!name || !link) { res.status(400).json({ error: 'name and link required' }); return; }
    if (!isValidMarketplaceUrl(link)) {
      res.status(400).json({ error: 'Недопустимый URL ссылки' }); return;
    }
    const id = addRow({ name, price: price || '', link, marketplace: marketplace || '', rating: rating || 0, category: category || '' });
    res.json({ id, ok: true });
  });

  // SPA fallback: serve index.html for all non-API, non-file routes
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'dist', 'public', 'index.html'));
  });

  return { app, wss };
}

export function broadcast(type: string, data: any): void {
  if ((global as any).__wss) {
    const msg = JSON.stringify({ type, data });
    (global as any).__wss.clients.forEach((client: WebSocket) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  }
}
