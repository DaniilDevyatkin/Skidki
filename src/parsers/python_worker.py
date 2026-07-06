#!/usr/bin/env python3
"""Ultimate parser: undetected-chromedriver for marketplace parsing."""

import json
import sys
import time
import re
import os
import signal
import contextlib
import io
import concurrent.futures
import threading

os.environ['WDM_LOG_LEVEL'] = '0'
os.environ['PYTHONIOENCODING'] = 'utf-8'

if sys.stdout.encoding != 'utf-8':
    sys.stdout = open(sys.stdout.fileno(), mode='w', encoding='utf-8', buffering=1)

import warnings
warnings.filterwarnings('ignore', category=UserWarning, module='undetected_chromedriver')

import undetected_chromedriver as uc
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

MARKETPLACES = {
    'wildberries': {
        'name': 'Wildberries',
        'domain': 'www.wildberries.ru',
        'selectors': {
            'product_card': '.product-card, article, .card-item, .product-card__wrapper',
            'name': '.product-card__name, .card-item__name, .name, a[href*="/catalog/"]',
            'price': '.price__lower, .price, .product-card__price, .card-item__price',
            'link': 'a[href*="/catalog/"]',
        }
    },
    'avito': {
        'name': 'Avito',
        'domain': 'avito.ru',
        'selectors': {
            'product_card': '[data-marker="item"]',
            'name': 'a[data-marker="item-title"]',
            'price': 'meta[itemprop="price"], [data-marker="item-price-value"], [data-marker="item-price"]',
            'link': 'a[data-marker="item-title"]',
        }
    },
    'ozon': {
        'name': 'Ozon',
        'domain': 'ozon.ru',
        'selectors': {
            'product_card': 'a[href*="/product/"], [data-widget="searchResultsV2"] a, [data-widget="searchResultsV2"] [class*="tile"], .m3v_23, .tile-root, .widget-search-result-container a[href*="/product/"]',
            'name': '[class*="tsBody"], [class*="title"], [class*="name"], a[href*="/product/"] span, .m3v_23 [class*="text"]',
            'price': '[class*="price"], [class*="c35"], [class*="money"], [data-widget="searchResultsV2"] [class*="money"]',
            'link': 'a[href*="/product/"]',
        }
    }
}

BLOCK_SIGNALS = [
    'captcha', 'robot', 'подозрительн', 'почти готово',
    'access denied', 'please wait', 'failed dramatically',
    'что-то пошло не так', 'just a moment', 'checking your browser',
    'пазл', 'ползунок', 'подтвердит', 'проверк',
    'mmMwWLliI0fiflO&1',
]

BOT_PRODUCT_NAMES = [
    'пазл', 'ползунок', 'подтвердит', 'проверк',
    'captcha', 'robot', 'access denied',
    'что-то не так', 'что то не так',
]

PROMO_NAMES = [
    'лови лучшие цены', 'распродажа', 'акция', 'скидка',
    'новинка', 'хит продаж', 'популярное', 'рекомендуем',
    'купить', 'оформить', 'подробнее', 'в корзину',
    'добавить в корзину', 'показать ещё', 'загрузить ещё',
    'товар дня', 'специальная цена', 'выгодно', 'суперцена',
    'промокод', 'доставка', 'самовывоз', 'бонус', 'кэшбэк',
    'избранное', 'сравнить', 'пожаловаться',
]

BOT_PRODUCT_RE = re.compile('|'.join(re.escape(w) for w in BOT_PRODUCT_NAMES), re.IGNORECASE)
PROMO_RE = re.compile('|'.join(re.escape(w) for w in PROMO_NAMES), re.IGNORECASE)


def normalize_rating(rating):
    """Normalize rating to 0-5 scale. Returns 0 if invalid."""
    try:
        r = float(rating)
    except (TypeError, ValueError):
        return 0
    if r <= 0 or r > 100:
        return 0
    if r > 10:
        r = r / 10
    if r > 5:
        r = r / 2
    if r <= 0 or r > 5:
        return 0
    return round(r, 1)


def is_bot_name(name):
    """Check if name looks like captcha/bot/promo garbage."""
    if not name or len(name) < 3:
        return True
    # Pure numeric ID (e.g. "1009437087") — always reject
    if re.match(r'^\d+$', name.strip()):
        return True
    alpha = sum(1 for c in name if c.isalpha())
    if alpha < 2:
        return True
    # Bot/captcha phrases — always reject
    if BOT_PRODUCT_RE.search(name):
        return True
    # Promo phrases — only reject if the name is SHORT (likely a banner, not a product)
    if len(name) < 40 and PROMO_RE.search(name):
        return True
    # Starts with digit and looks like a price (e.g. "509 ₽", "1 234 руб")
    if re.match(r'^\d', name.strip()):
        if re.search(r'[₽руб]', name) or len(name) < 15:
            return True
    return False


def extract_text(el):
    try:
        return el.text.strip()
    except:
        try:
            return (el.get_attribute('innerText') or '').strip()
        except:
            return ''


PRICE_RE = re.compile(r'(\d[\d\s]*₽)')


def normalize_price(text):
    if not text:
        return text
    m = PRICE_RE.search(text)
    return m.group(1) if m else text


MAX_PRODUCTS = 100
MAX_SCROLLS = 200
SCROLL_WAIT = 2.0
TAB_BATCH_SIZE = 10
TAB_MAX_RETRIES = 3
TAB_RETRY_WAIT = 1.5

EXTRACT_DETAIL_JS = """
    const name = (document.querySelector('h1') || document.querySelector('[class*="title"]') || {}).textContent || '';
    let price = '';
    for (const sel of ['[class*="money"]', '[class*="c35"]', '[class*="price"]', '[class*="cost"]',
                        '[data-auto*="price"]', '[class*="Price"]', '[class*="snippet-price"]']) {
        const el = document.querySelector(sel);
        if (el && el.textContent.trim().match(/\\d/)) { price = el.textContent.trim(); break; }
    }
    let rating = 0;
    const r = document.querySelector('[class*="rating"], [class*="star"], [class*="score"]');
    if (r) {
        const m = r.textContent.trim().match(/(\\d+(?:[.,]\\d+)?)/);
        if (m) { let rr = parseFloat(m[1].replace(',', '.')); if (rr > 10) rr = rr / 10; if (rr <= 5) rating = rr; }
    }
    if (!rating) {
        const all = document.querySelectorAll('span, div, strong');
        for (const el of all) {
            const t = el.textContent.trim();
            if (t.length > 20 || t.length < 1) continue;
            const m = t.match(/^(\\d+(?:[.,]\\d+)?)\\s*[★\\*☆]/);
            if (m) { const rv = parseFloat(m[1].replace(',', '.')); if (rv > 0 && rv <= 5) { rating = rv; break; } }
        }
    }
    return { name: name.trim(), price: price, rating: rating };
"""

EXTRACT_OZON_DETAIL_JS = """
    const name = (document.querySelector('h1') || document.querySelector('[class*="title"]') || {}).textContent || '';
    let price = '';
    for (const sel of ['[class*="tsHeadline600"]', '[class*="tsHeadline500"]',
                        '[class*="money"]', '[class*="c35"]', '[class*="price"]', '[class*="cost"]',
                        '[data-auto*="price"]', '[class*="Price"]', '[class*="snippet-price"]']) {
        const el = document.querySelector(sel);
        if (el && el.textContent.trim().match(/\\d/)) {
            const txt = el.textContent.trim();
            const nums = txt.replace(/[^\\d]/g, '');
            if (nums.length >= 2 && parseInt(nums) > 50) { price = txt; break; }
        }
    }
    if (!price) {
        const candidates = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        let node;
        while (node = walker.nextNode()) {
            const t = node.textContent.trim();
            if (t.includes('\\u20BD') && /\\d/.test(t) && t.length < 30) {
                const nums = t.replace(/[^\\d]/g, '');
                if (nums.length >= 2 && parseInt(nums) > 50) candidates.push(t);
            }
        }
        if (candidates.length > 0) {
            candidates.sort((a, b) => parseInt(a.replace(/[^\\d]/g, '')) - parseInt(b.replace(/[^\\d]/g, '')));
            price = candidates[Math.min(1, candidates.length - 1)];
        }
    }
    let rating = 0;
    const r = document.querySelector('[class*="rating"], [class*="star"], [class*="score"]');
    if (r) {
        const m = r.textContent.trim().match(/(\\d+(?:[.,]\\d+)?)/);
        if (m) { let rr = parseFloat(m[1].replace(',', '.')); if (rr > 10) rr = rr / 10; if (rr <= 5) rating = rr; }
    }
    if (!rating) {
        const all = document.querySelectorAll('span, div, strong');
        for (const el of all) {
            const t = el.textContent.trim();
            if (t.length > 20 || t.length < 1) continue;
            const m = t.match(/^(\\d+(?:[.,]\\d+)?)\\s*[★\\*☆]/);
            if (m) { const rv = parseFloat(m[1].replace(',', '.')); if (rv > 0 && rv <= 5) { rating = rv; break; } }
        }
    }
    return { name: name.trim(), price: price, rating: rating };
"""

EXTRACT_FAST_JS = """
    let price = '';
    const meta = document.querySelector('meta[itemprop="price"]');
    if (meta) {
        const content = (meta.getAttribute('content') || '').trim();
        if (content && /\\d/.test(content)) price = content + ' \\u20BD';
    }
    if (!price) {
        for (const sel of ['[data-marker="item-price-value"]', '[data-marker="item-price"]',
                            '[class*="money"]', '[class*="c35"]', '[class*="price"]', '[class*="cost"]',
                            '[data-auto*="price"]', '[class*="Price"]', '[class*="snippet-price"]']) {
            const el = document.querySelector(sel);
            if (el && el.textContent.trim().match(/\\d/)) { price = el.textContent.trim(); break; }
        }
    }
    return price;
"""

EXTRACT_OZON_FAST_JS = """
    let price = '';
    const meta = document.querySelector('meta[itemprop="price"]');
    if (meta) {
        const content = (meta.getAttribute('content') || '').trim();
        if (content && /\\d/.test(content)) price = content + ' \\u20BD';
    }
    if (!price) {
        for (const sel of ['[class*="tsHeadline600"]', '[class*="tsHeadline500"]',
                            '[class*="money"]', '[class*="c35"]',
                            '[class*="price"]', '[class*="cost"]',
                            '[data-auto*="price"]', '[class*="Price"]', '[class*="snippet-price"]']) {
            const el = document.querySelector(sel);
            if (el && el.textContent.trim().match(/\\d/)) {
                const txt = el.textContent.trim();
                const nums = txt.replace(/[^\\d]/g, '');
                if (nums.length >= 2 && parseInt(nums) > 50) { price = txt; break; }
            }
        }
    }
    if (!price) {
        const candidates = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        let node;
        while (node = walker.nextNode()) {
            const t = node.textContent.trim();
            if (t.includes('\\u20BD') && /\\d/.test(t) && t.length < 30) {
                const nums = t.replace(/[^\\d]/g, '');
                if (nums.length >= 2 && parseInt(nums) > 50) candidates.push(t);
            }
        }
        if (candidates.length > 0) {
            candidates.sort((a, b) => parseInt(a.replace(/[^\\d]/g, '')) - parseInt(b.replace(/[^\\d]/g, '')));
            price = candidates[Math.min(1, candidates.length - 1)];
        }
    }
    return price;
"""


def open_tabs_batch(driver, links):
    """Open multiple links as new tabs."""
    for link in links:
        try:
            driver.execute_script(f"window.open('{link}', '_blank');")
        except Exception as e:
            print(f'  Failed to open tab: {e}', file=sys.stderr)
    time.sleep(0.3)


def wait_for_tabs_load(driver, tab_handles, timeout=5):
    """Wait for tabs to finish loading (poll document.readyState)."""
    deadline = time.time() + timeout
    pending = set(range(len(tab_handles)))
    while pending and time.time() < deadline:
        for idx in list(pending):
            try:
                driver.switch_to.window(tab_handles[idx])
                ready = driver.execute_script("return document.readyState")
                if ready == 'complete':
                    pending.discard(idx)
            except:
                pending.discard(idx)
        if pending:
            time.sleep(0.2)


def extract_from_tabs(driver, links, originals):
    """Switch to each opened tab, extract price, close tab. Optimized for speed."""
    updated = []
    window_handles = list(driver.window_handles)
    tab_handles = window_handles[1:]

    wait_for_tabs_load(driver, tab_handles, timeout=4)

    for i, link in enumerate(links):
        if i >= len(tab_handles):
            break
        original = originals.get(link)
        if not original:
            continue
        handle = tab_handles[i]

        try:
            driver.switch_to.window(handle)
            dp = driver.execute_script(EXTRACT_FAST_JS)
            dp = normalize_price(dp) if dp else ''

            if dp and dp != original['price']:
                dn = original['name']
                dr = original['rating']
                updated.append({
                    'name': dn[:200],
                    'price': dp,
                    'rating': dr,
                    'link': link,
                    'marketplace': original.get('marketplace', ''),
                })
                original['price'] = dp
                print(f'  Updated: {original["name"][:40]} {original["price"]} -> {dp}', file=sys.stderr)
        except Exception as e:
            print(f'  Tab error [{i}]: {e}', file=sys.stderr)

    for handle in tab_handles:
        try:
            driver.switch_to.window(handle)
            driver.close()
        except:
            pass
    if window_handles:
        try:
            driver.switch_to.window(window_handles[0])
        except:
            pass

    return updated


def extract_ozon_category(driver, marketplace_name):
    """Extract all visible products from Ozon category page — price via TreeWalker."""
    products = driver.execute_script("""
        const market = arguments[0];
        const items = [];
        const seen = new Set();

        function getTile(el) {
            if (!el) return null;
            for (let i = 0; i < 5; i++) {
                const c = (el.className || '') + ' ' + (el.getAttribute('data-widget') || '');
                if (c.includes('tile') || c.includes('card') || c.includes('item') || c.includes('widget')) return el;
                el = el.parentElement;
                if (!el || el === document.body) return null;
            }
            return null;
        }

        const priceItems = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        let node;
        while (node = walker.nextNode()) {
            const t = node.textContent.trim();
            if (t.includes('\\u20BD') && /\\d/.test(t) && t.length < 30) {
                const tile = getTile(node.parentElement);
                priceItems.push({ text: t, tile: tile });
            }
        }

        const links = document.querySelectorAll('a[href*="/product/"]');
        links.forEach(link => {
            const href = link.getAttribute('href');
            if (!href || !href.includes('/product/')) return;

            let name = '';
            const nEl = link.querySelector('[class*="tsBody"], [class*="title"], [class*="name"]');
            if (nEl && nEl.textContent.trim().length > 3) {
                name = nEl.textContent.trim();
            } else {
                name = link.textContent.trim();
            }
            if (!name || name.length < 3 || seen.has(name)) return;
            const botWords = ['пазл','ползунок','подтвердит','проверк','captcha','robot','access denied'];
            if (botWords.some(b => name.toLowerCase().includes(b))) return;
            seen.add(name);

            let price = '';
            const linkTile = getTile(link);
            const tilePrices = [];
            for (const pi of priceItems) {
                if (pi.tile && pi.tile === linkTile) tilePrices.push(pi.text);
            }
            if (tilePrices.length > 0) {
                const clean = tilePrices.filter(t => !t.includes('-') && !t.includes('%') && !t.includes('\\u2212') && !t.includes('−'));
                if (clean.length > 0) {
                    price = clean[0];
                } else {
                    // Extract first price from concatenated string (e.g. "92 376 ₽143 738 ₽−35%")
                    const m = tilePrices[0].match(/(\\d[\\d\\s]*₽)/);
                    price = m ? m[1] : tilePrices[0];
                }
            }
            if (!price) {
                for (const root of [link.parentElement, link.parentElement ? link.parentElement.parentElement : null]) {
                    if (!root) continue;
                    for (const sel of ['[class*="tsHeadline600"]', '[class*="tsHeadline500"]', '[class*="money"]', '[class*="c35"]', '[class*="price"]', '[class*="cost"]']) {
                        const el = root.querySelector(sel);
                        if (el && el.textContent.trim().match(/\\d/)) {
                            price = el.textContent.trim();
                            break;
                        }
                    }
                    if (price) break;
                }
            }
            if (!price && link.parentElement) {
                const near = link.parentElement.querySelectorAll('span, div, strong');
                for (const el of near) {
                    const t = el.textContent.trim();
                    if (t.length < 50 && t.includes('\\u20BD') && /\\d/.test(t)) {
                        price = t; break;
                    }
                }
            }

            let rating = 0;
            // Find the tile container for broader rating search
            let ratingRoot = linkTile || link.parentElement;
            // Walk up once more to cover hashed class nesting
            if (ratingRoot && !ratingRoot.className.includes('tile') && !ratingRoot.className.includes('card')) {
                const pr = ratingRoot.parentElement;
                if (pr && pr !== document.body) ratingRoot = pr;
            }
            if (ratingRoot) {
                // Ozon uses hashed classes, search by text pattern instead
                const allEls = ratingRoot.querySelectorAll('span, div, strong, b');
                for (const el of allEls) {
                    const t = (el.textContent || '').trim();
                    if (/^(\\d+(?:[.,]\\d+)?)\\s*★/.test(t) || /^(\\d+(?:[.,]\\d+)?)\\s*\\*/.test(t)) {
                        const m = t.match(/(\\d+(?:[.,]\\d+)?)/);
                        if (m) { rating = parseFloat(m[1].replace(',', '.')); if (rating > 10) rating = rating / 10; break; }
                    }
                }
                // Fallback: any text node near the price containing a digit followed by star
                if (!rating) {
                    const r = ratingRoot.querySelector('[class*="rating"], [class*="star"], [class*="score"], [class*="grade"]');
                    if (r) {
                        const m = r.textContent.trim().match(/(\\d+(?:[.,]\\d+)?)/);
                        if (m) { rating = parseFloat(m[1].replace(',', '.')); if (rating > 10) rating = rating / 10; }
                    }
                }
            }

            items.push({
                name: name.substring(0, 200),
                price: price,
                link: href.startsWith('http') ? href : 'https://www.ozon.ru' + href,
                marketplace: market,
                rating: rating,
            });
        });
        return items;
    """, marketplace_name)

    # Normalize prices (extract first price from any concatenated strings)
    for p in products:
        p['price'] = normalize_price(p['price'])

    return products


def parse_ozon_products(driver, marketplace_name, url, skip_links):
    """Parse Ozon: two-phase — 1) scroll category, collect all; 2) navigate new products."""
    print(f'  Opening Ozon category: {url}', file=sys.stderr)
    driver.get(url)
    time.sleep(10)
    title = driver.title
    page_source = driver.page_source
    combined = (title.lower() + ' ' + page_source[:3000].lower())
    for signal in BLOCK_SIGNALS:
        if signal in combined:
            return {'error': f'Ozon blocked: {signal}', 'products': []}

    skip_set = set(skip_links)
    all_products = []
    seen_names = set()
    cached_count = 0
    new_count_phase1 = 0

    # === Phase 1: scroll & extract all from category page ===
    stale_scrolls = 0
    for scroll_i in range(MAX_SCROLLS):
        if new_count_phase1 >= MAX_PRODUCTS:
            print(f'  Reached {MAX_PRODUCTS} new unique products, stopping phase 1', file=sys.stderr)
            break

        batch = extract_ozon_category(driver, marketplace_name)

        new_in_batch = 0
        for p in batch:
            if p['name'] in seen_names:
                continue
            seen_names.add(p['name'])
            all_products.append(p)
            new_in_batch += 1
            if p['link'] in skip_set:
                cached_count += 1
            else:
                new_count_phase1 += 1

        print(f'  Scroll {scroll_i + 1}: {len(all_products)} total (+{new_in_batch}) — {cached_count} cached, {new_count_phase1} new unique', file=sys.stderr)

        if new_count_phase1 >= MAX_PRODUCTS:
            break

        if new_in_batch == 0:
            stale_scrolls += 1
            if stale_scrolls >= 10:
                print(f'  Page stalled ({stale_scrolls} empty scrolls), stopping', file=sys.stderr)
                break
        else:
            stale_scrolls = 0

        # Click "Показать ещё"
        try:
            btns = driver.find_elements(By.XPATH, "//*[contains(text(),'Показать ещё') or contains(text(),'Показать еще')]")
            for b in btns:
                if b.is_displayed():
                    driver.execute_script("arguments[0].click()", b)
                    print(f'  Clicked "Показать ещё"', file=sys.stderr)
                    time.sleep(3)
                    break
        except:
            pass

        try:
            driver.execute_script("""
                const w = document.querySelector('[data-widget="searchResultsV2"], [class*="search-result"], [class*="catalog"]');
                if (w) w.scrollTop = w.scrollHeight;
                window.scrollTo(0, document.body.scrollHeight);
            """)
            time.sleep(SCROLL_WAIT)
        except:
            break

    if not all_products:
        return {'error': f'No products found. Title: "{title}"', 'products': []}

    # === Phase 2: multi-tab batch detail parse ===
    new_parsed = 0
    new_links = []
    new_indices = []
    for i, p in enumerate(all_products):
        if p['link'] in skip_set:
            continue
        if 0 < p.get('rating', 0) < 4.1:
            continue
        new_links.append(p['link'])
        new_indices.append(i)

    print(f'  Phase 2: {len(new_links)} new products to detail-parse (batch size {TAB_BATCH_SIZE})', file=sys.stderr)

    for batch_start in range(0, len(new_links), TAB_BATCH_SIZE):
        batch_links = new_links[batch_start:batch_start + TAB_BATCH_SIZE]
        batch_indices = new_indices[batch_start:batch_start + TAB_BATCH_SIZE]

        window_handles = []
        tab_handles = []
        try:
            open_tabs_batch(driver, batch_links)
            window_handles = list(driver.window_handles)
            tab_handles = window_handles[1:]

            for j, link in enumerate(batch_links):
                if j >= len(tab_handles):
                    break
                idx = batch_indices[j]
                p = all_products[idx]
                handle = tab_handles[j]

                try:
                    driver.switch_to.window(handle)
                    time.sleep(1)

                    # Retry loop: refresh until page loads or max retries
                    for attempt in range(TAB_MAX_RETRIES):
                        page_source = driver.page_source
                        title = driver.title or ''
                        combined = (title.lower() + ' ' + page_source[:3000].lower())
                        blocked = any(signal in combined for signal in BLOCK_SIGNALS)
                        if not blocked:
                            break
                        print(f'  Bot check on attempt {attempt + 1}/{TAB_MAX_RETRIES}: {link[:60]}', file=sys.stderr)
                        if attempt < TAB_MAX_RETRIES - 1:
                            try:
                                driver.refresh()
                                time.sleep(TAB_RETRY_WAIT)
                            except:
                                break

                    detail = driver.execute_script(EXTRACT_DETAIL_JS)
                    dn = detail.get('name', '') or p['name']
                    if is_bot_name(dn):
                        dn = p['name']
                    dp = normalize_price(detail.get('price', '') or p['price'])
                    dr = normalize_rating(detail.get('rating', 0) or p['rating'])
                    if dn and dn != p['name']:
                        seen_names.add(dn)
                    all_products[idx] = {**p, 'name': dn[:200], 'price': dp, 'rating': dr}
                    new_parsed += 1
                except Exception as e:
                    print(f'  Tab detail error: {e}', file=sys.stderr)

            for handle in tab_handles:
                try:
                    driver.switch_to.window(handle)
                    driver.close()
                except:
                    pass
            if window_handles:
                try:
                    driver.switch_to.window(window_handles[0])
                except:
                    pass

            print(f'  Phase 2 batch: {new_parsed} done so far', file=sys.stderr)
        except Exception as e:
            print(f'  Phase 2 batch error: {e}', file=sys.stderr)
            for h in tab_handles:
                try:
                    driver.switch_to.window(h)
                    driver.close()
                except:
                    pass
            if window_handles:
                try:
                    driver.switch_to.window(window_handles[0])
                except:
                    pass

    # Normalize ratings and filter out bot/captcha products and rating < 4.1
    for p in all_products:
        p['rating'] = normalize_rating(p.get('rating', 0))
    all_products = [p for p in all_products if not is_bot_name(p['name']) and not (0 < p['rating'] < 4.1)]

    print(f'  Done: {len(all_products)} products ({cached_count} cached, {new_count_phase1} new unique, {new_parsed} detailed)', file=sys.stderr)
    # Return only NEW products (not in skip_set)
    new_products = [p for p in all_products if p['link'] not in skip_set]
    return {'error': None, 'products': new_products[:MAX_PRODUCTS * 2]}


def parse_avito_products(driver, marketplace_name, url, skip_links):
    """Parse Avito: navigate via homepage first, paginate through pages, extract name+price (no rating)."""
    print(f'  Opening Avito category: {url}', file=sys.stderr)

    # Step 1: visit avito.ru homepage (less bot detection)
    try:
        driver.get('https://www.avito.ru')
        time.sleep(3)
        # Accept cookies if the button is present
        try:
            cookie_btn = driver.find_element(By.XPATH, "//button[contains(text(),'Принять') or contains(text(),'Согласен') or contains(text(),'Хорошо')]")
            if cookie_btn.is_displayed():
                cookie_btn.click()
                time.sleep(1)
        except:
            pass
    except Exception as e:
        print(f'  Homepage nav warning: {e}', file=sys.stderr)

    # Step 2: navigate to the actual search URL
    driver.get(url)
    time.sleep(8)

    title = driver.title
    page_source = driver.page_source
    combined = (title.lower() + ' ' + page_source[:3000].lower())
    for signal in BLOCK_SIGNALS:
        if signal in combined:
            return {'error': f'Avito blocked: {signal}', 'products': []}

    skip_set = set(skip_links)
    all_products = []
    seen_names = set()
    cached_count = 0
    new_count_total = 0

    # Wait for items to render (scroll triggers React hydration)
    try:
        WebDriverWait(driver, 15).until(
            EC.presence_of_element_located((By.CSS_SELECTOR, '[data-marker="item"]'))
        )
    except:
        pass
    time.sleep(1)

    for page_i in range(MAX_SCROLLS):
        if new_count_total >= MAX_PRODUCTS:
            break

        # Scroll to trigger lazy images
        driver.execute_script("window.scrollTo(0, document.body.scrollHeight/3);")
        time.sleep(1)
        driver.execute_script("window.scrollTo(0, document.body.scrollHeight*2/3);")
        time.sleep(1)
        driver.execute_script("window.scrollTo(0, 0);")
        time.sleep(1)

        # Extract products from current page
        batch = extract_avito_items(driver, marketplace_name)
        print(f'  Page {page_i + 1}: found {len(batch)} items', file=sys.stderr)

        new_in_batch = 0
        for p in batch:
            if p['name'] in seen_names:
                continue
            seen_names.add(p['name'])
            all_products.append(p)
            new_in_batch += 1
            if p['link'] in skip_set:
                cached_count += 1
            else:
                new_count_total += 1

        print(f'  Page {page_i + 1}: {len(all_products)} total (+{new_in_batch}) — {cached_count} cached, {new_count_total} new unique', file=sys.stderr)

        if new_count_total >= MAX_PRODUCTS:
            break

        if new_in_batch == 0:
            if page_i == 0:
                html_path = save_avito_debug(driver, url)
                print(f'  [avito] No items found with current selectors. Debug: {html_path}', file=sys.stderr)
            break

        # Try to click "Следующая" (Next) or the next page number
        next_clicked = False
        try:
            # Method 1: find "Дальше" / "Следующая" button
            next_btn = driver.find_element(By.XPATH, "//a[contains(@class,'pagination') and contains(text(),'Следующая')] | //a[contains(@class,'pagination') and contains(text(),'Дальше')] | //a[@aria-label='Следующая'] | //a[contains(@aria-label,'next')] | //li[contains(@class,'next')]/a")
            if next_btn.is_displayed():
                driver.execute_script("arguments[0].click()", next_btn)
                next_clicked = True
                print(f'  Clicked next page via link', file=sys.stderr)
        except:
            pass

        if not next_clicked:
            try:
                # Method 2: find the current active page number and click the next one
                current = driver.find_element(By.XPATH, "//span[contains(@class,'pagination-item-active')] | //a[contains(@class,'active')] | //li[contains(@class,'active')]")
                page_num = int((current.text or '0').strip())
                next_link = driver.find_element(By.XPATH, f"//a[contains(@class,'pagination') and text()='{page_num + 1}'] | //a[text()='{page_num + 1}']")
                if next_link.is_displayed():
                    driver.execute_script("arguments[0].click()", next_link)
                    next_clicked = True
                    print(f'  Clicked page {page_num + 1}', file=sys.stderr)
            except:
                pass

        if not next_clicked:
            try:
                # Method 3: scroll to the bottom and try generic pagination links
                pagination_links = driver.find_elements(By.CSS_SELECTOR, 'a[href*="p="], a[href*="page="], [class*="pagination"] a')
                for link in pagination_links:
                    href = link.get_attribute('href') or ''
                    text = (link.text or '').strip()
                    if text.isdigit() and int(text) > (page_i + 1):
                        if link.is_displayed():
                            driver.execute_script("arguments[0].click()", link)
                            next_clicked = True
                            print(f'  Clicked page via generic link: {text}', file=sys.stderr)
                            break
            except:
                pass

        if not next_clicked:
            print(f'  No more pages, stopping', file=sys.stderr)
            break

        time.sleep(SCROLL_WAIT)

    if not all_products:
        return {'error': f'No products found. Title: "{title}"', 'products': []}

    # No Phase 2 for Avito — just name + price, no rating
    for p in all_products:
        p['rating'] = 0

    print(f'  Done: {len(all_products)} products ({cached_count} cached, {new_count_total} new unique)', file=sys.stderr)
    # Return only NEW products (not in skip_set)
    new_products = [p for p in all_products if p['link'] not in skip_set]
    return {'error': None, 'products': new_products[:MAX_PRODUCTS * 2]}


def extract_avito_items(driver, marketplace_name):
    """Extract Avito items using selectors from actual page structure.
    Items are at document.body level with data-marker='item'."""
    try:
        return driver.execute_script("""
            const items = [];
            const seen = new Set();

            const cards = document.querySelectorAll('[data-marker="item"]');
            for (const card of cards) {
                const link = card.querySelector('a[data-marker="item-title"]');
                if (!link || !link.href) continue;
                let href = link.href;
                if (!href || seen.has(href)) continue;

                let name = (link.textContent || '').trim();
                if (!name || name.length < 5) continue;

                const nlow = name.toLowerCase();
                if (nlow.startsWith('ещё') || nlow.startsWith('еще') || nlow.includes('фото')) continue;

                let price = '';
                const priceMeta = card.querySelector('meta[itemprop="price"]');
                if (priceMeta) {
                    const content = (priceMeta.getAttribute('content') || '').trim();
                    if (content) price = content + ' \\u20BD';
                }
                if (!price) {
                    const priceVal = card.querySelector('[data-marker="item-price-value"]');
                    if (priceVal) price = (priceVal.textContent || '').trim();
                }
                if (!price) {
                    const priceEl = card.querySelector('[data-marker="item-price"]');
                    if (priceEl) price = (priceEl.textContent || '').trim();
                }

                seen.add(href);
                items.push({ name: name.substring(0, 200), price: price, link: href, marketplace: arguments[0], rating: 0 });
            }
            return items;
        """, marketplace_name)
    except Exception:
        return driver.execute_script("""
            const items = [];
            const seen = new Set();
            const allLinks = document.querySelectorAll('a[href*="/avito.ru/"], a[href*="/"]');
            for (const a of allLinks) {
                const h = a.href || '';
                if (!h || seen.has(h) || h.includes('#') || h.includes('javascript')) continue;
                const text = (a.textContent || '').trim();
                if (!text || text.length < 5 || text.length > 80) continue;
                const nlow = text.toLowerCase();
                if (nlow.startsWith('ещё') || nlow.startsWith('еще') || nlow.includes('магазин') || nlow.includes('продавец') || nlow.includes('корзина')) continue;
                const parent = a.closest('div[class*="item"], div[data-marker], li, article') || a.parentElement;
                if (!parent) continue;
                const priceEl = parent.querySelector('meta[itemprop="price"], [data-marker="item-price"], [class*="price"]');
                let price = '';
                if (priceEl) {
                    if (priceEl.tagName === 'META') {
                        price = (priceEl.getAttribute('content') || '') + ' \\u20BD';
                    } else {
                        price = (priceEl.textContent || '').trim();
                    }
                }
                if (!price || !/\\d/.test(price)) continue;
                seen.add(h);
                items.push({ name: text.substring(0, 200), price: price, link: h, marketplace: arguments[0], rating: 0 });
            }
            return items;
        """, marketplace_name)


def save_avito_debug(driver, url):
    """Save Avito page source and screenshot for debugging."""
    try:
        import tempfile
        ts = int(time.time())
        html_path = os.path.join(os.environ.get('TEMP', '/tmp'), f'avito_page_{ts}.html')
        with open(html_path, 'w', encoding='utf-8') as f:
            f.write(driver.page_source)
        png_path = os.path.join(os.environ.get('TEMP', '/tmp'), f'avito_page_{ts}.png')
        driver.save_screenshot(png_path)
        print(f'  Avito debug saved: {html_path}', file=sys.stderr)
        return html_path
    except:
        return ''


def extract_generic_products(driver, sel, marketplace_name):
    """Extract products using generic selectors + text-based fallback."""
    cards = driver.find_elements(By.CSS_SELECTOR,
        sel['product_card'] + ', article, [data-nm-id], .product-card')
    print(f'    CSS cards found: {len(cards)}', file=sys.stderr)
    seen = set()
    products = []

    if cards:
        for card in cards:
            text = extract_text(card)
            if len(text) < 20:
                continue

            name_el = None
            for css in [sel['name'], 'h3', '[class*=name]', '[class*=title]']:
                try:
                    name_el = card.find_element(By.CSS_SELECTOR, css)
                    if extract_text(name_el):
                        break
                except:
                    continue

            if not name_el:
                continue
            name = extract_text(name_el)
            if not name or len(name) < 3 or name in seen:
                continue
            if is_bot_name(name):
                continue
            seen.add(name)
            name = name[:200]

            price = ''
            for css in [sel['price'], '[class*=price]', '[data-auto*="price"]']:
                try:
                    price_el = card.find_element(By.CSS_SELECTOR, css)
                    p = (extract_text(price_el) or '').replace('\n', ' ').strip()
                    if re.search(r'\d', p):
                        price = p
                        break
                except:
                    continue

            link = ''
            for css in [sel['link'], 'a[href]']:
                try:
                    link_el = card.find_element(By.CSS_SELECTOR, css)
                    href = link_el.get_attribute('href')
                    if href and href.startswith('http'):
                        link = href
                        break
                except:
                    continue

            rating = 0
            for css in ['[class*=rating]', '[data-auto*=rating]', '[class*=star]']:
                try:
                    r_el = card.find_element(By.CSS_SELECTOR, css)
                    r_text = extract_text(r_el)
                    m = re.search(r'(\d+(?:[.,]\d+)?)', r_text)
                    if m:
                        rating = float(m.group(1).replace(',', '.'))
                        if rating > 10:
                            rating = rating / 10
                        break
                except:
                    continue

            products.append({
                'name': name,
                'price': normalize_price(price),
                'link': link,
                'marketplace': marketplace_name,
                'rating': normalize_rating(rating),
            })

    # Text-based fallback: when CSS selectors miss products (changed classes, etc.)
    if not products:
        print(f'    CSS selectors found 0 products, trying text-based fallback...', file=sys.stderr)
        fallback = driver.execute_script("""
            const market = arguments[0];
            const items = [];
            const seenLinks = new Set();

            function getProductLink(el) {
                // Walk up looking for a direct parent link
                let temp = el;
                for (let i = 0; i < 8; i++) {
                    if (!temp || temp === document.body) break;
                    if (temp.tagName === 'A') {
                        const h = temp.href || '';
                        if (h && !h.includes('#') && (h.includes('/product/') || h.includes('/catalog/') || h.includes('/goods/') || h.includes('/item/') || /\\d{4,}/.test(h))) {
                            return temp;
                        }
                    }
                    temp = temp.parentElement;
                }
                // Not found via parents — look within the nearest container (for YM style: price sibling of link)
                temp = el;
                for (let i = 0; i < 6; i++) {
                    if (!temp || temp === document.body) break;
                    if (temp.tagName === 'ARTICLE' || temp.tagName === 'LI' || temp.tagName === 'SECTION' || temp.tagName === 'DIV') {
                        const links = temp.querySelectorAll('a[href]');
                        for (const a of links) {
                            const h = a.href || '';
                            if (h && !h.includes('#') && (h.includes('/product/') || h.includes('/catalog/') || h.includes('/goods/') || h.includes('/item/') || /\\d{4,}/.test(h))) {
                                return a;
                            }
                        }
                    }
                    temp = temp.parentElement;
                }
                return null;
            }

            function getCard(el) {
                for (let i = 0; i < 6; i++) {
                    if (!el || el === document.body) return null;
                    const tag = el.tagName.toLowerCase();
                    if (tag === 'article' || tag === 'li' || tag === 'tr') return el;
                    const c = (el.className || '') + ' ' + (el.getAttribute('data-auto') || '') + ' ' + (el.getAttribute('data-widget') || '');
                    if (c.includes('card') || c.includes('product') || c.includes('snippet') || c.includes('tile') || c.includes('item') || c.includes('searchOrganic')) return el;
                    el = el.parentElement;
                }
                return null;
            }

            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
            let node;
            while (node = walker.nextNode()) {
                const t = node.textContent.trim();
                if (!t.includes('\\u20BD') || !/\\d/.test(t) || t.length > 40) continue;

                const linkEl = getProductLink(node.parentElement);
                if (!linkEl) continue;
                const href = linkEl.href;
                if (!href || seenLinks.has(href)) continue;

                const card = getCard(node.parentElement);
                let name = '';

                // Try to find name in link itself
                const nameSel = linkEl.querySelector('h1, h2, h3, [class*=name], [class*=title]');
                if (nameSel) name = nameSel.textContent.trim();

                // Or in the card
                if (!name && card) {
                    const n2 = card.querySelector('h1, h2, h3, [class*=name], [class*=title], [data-auto*="title"]');
                    if (n2) name = n2.textContent.trim();
                }

                // Last resort: link text
                if (!name) name = linkEl.textContent.trim();
                name = name.replace(/\\s+/g, ' ').trim();
                if (!name || name.length < 5) continue;

                // Reject promotional/banner names
                const promoWords = ['лови лучшие цены','распродажа','акция','скидка','новинка',
                    'хит продаж','популярное','рекомендуем','купить','в корзину',
                    'показать ещё','товар дня','суперцена','промокод','доставка',
                    'избранное','сравнить','кэшбэк','бонус'];
                const nlow = name.toLowerCase();
                let isPromo = false;
                for (const w of promoWords) { if (nlow.includes(w)) { isPromo = true; break; } }
                if (isPromo) continue;

                // Reject names starting with digits (price-like)
                if (/^\\d/.test(name)) continue;

                // Reject names with very few letters (mostly numbers/symbols)
                let letterCount = 0;
                for (let k = 0; k < name.length; k++) { if (/[a-zA-Zа-яА-ЯёЁ]/.test(name[k])) letterCount++; }
                if (letterCount < 4) continue;

                // Price is the newline-trimmed text
                const priceText = t.split('\\n')[0].trim();

                // Rating
                let rating = 0;
                const container = card || linkEl.parentElement;
                if (container) {
                    const rEl = container.querySelector('[class*=rating], [class*=star], [data-auto*=rating]');
                    if (rEl) {
                        const m2 = rEl.textContent.trim().match(/(\\d+(?:[.,]\\d+)?)/);
                        if (m2) {
                            let rr = parseFloat(m2[1].replace(',', '.'));
                            if (rr > 10) rr = rr / 10;
                            if (rr > 5) rr = rr / 2;
                            if (rr > 5) continue;
                            rating = rr;
                        }
                    }
                }

                seenLinks.add(href);
                items.push({ name: name.substring(0, 200), price: priceText, link: href, marketplace: market, rating: rating });
            }

            return items;
        """, marketplace_name)

        print(f'    text-based fallback extracted: {len(fallback)} items', file=sys.stderr)
        for p in fallback:
            if p['name'] in seen or is_bot_name(p['name']):
                continue
            seen.add(p['name'])
            p['price'] = normalize_price(p['price'])
            products.append(p)

    return products


def parse_marketplace(driver, mp, config, url, skip_links=None):
    if skip_links is None:
        skip_links = []
    skip_set = set(skip_links)

    if mp and mp.lower() == 'ozon':
        return parse_ozon_products(driver, config['name'], url, skip_links)

    if mp == 'avito':
        return parse_avito_products(driver, config['name'], url, skip_links)

    sel = config['selectors']
    driver.get(url)
    time.sleep(8)

    # Check for blocks
    page_source = driver.page_source
    title = driver.title
    combined = (title.lower() + ' ' + page_source[:3000].lower())

    for signal in BLOCK_SIGNALS:
        if signal in combined:
            return {'error': f'{config["name"]} blocked: {signal}', 'products': []}

    # Wait for first products
    try:
        WebDriverWait(driver, 12).until(
            EC.presence_of_all_elements_located((By.CSS_SELECTOR, sel['product_card']))
        )
    except:
        pass

    all_products = []
    seen_names = set()
    stale_scrolls = 0
    cached_count = 0
    new_count_total = 0

    for scroll_i in range(MAX_SCROLLS):
        if new_count_total >= MAX_PRODUCTS:
            print(f'  Reached {MAX_PRODUCTS} new unique products, stopping', file=sys.stderr)
            break

        # Extract current products
        batch = extract_generic_products(driver, sel, config['name'])
        print(f'  Title: "{driver.title[:80]}" | Cards found: {len(batch)}', file=sys.stderr)

        # Deduplicate and merge
        new_in_batch = 0
        for p in batch:
            if p['name'] not in seen_names:
                seen_names.add(p['name'])
                all_products.append(p)
                new_in_batch += 1
                if p['link'] in skip_set:
                    cached_count += 1
                else:
                    new_count_total += 1

        # Log progress
        print(f'  Scroll {scroll_i + 1}: {len(all_products)} total (+{new_in_batch}) — {cached_count} cached, {new_count_total} new unique', file=sys.stderr)

        if new_count_total >= MAX_PRODUCTS:
            break

        if new_in_batch == 0:
            stale_scrolls += 1
            if stale_scrolls >= 10:
                print(f'  Page stalled ({stale_scrolls} empty scrolls), stopping', file=sys.stderr)
                break
        else:
            stale_scrolls = 0
            try:
                btns = driver.find_elements(By.XPATH, "//*[contains(text(),'Показать ещё') or contains(text(),'Показать еще')]")
                for b in btns:
                    if b.is_displayed():
                        driver.execute_script("arguments[0].click()", b)
                        print(f'  Clicked "Показать ещё"', file=sys.stderr)
                        time.sleep(3)
                        break
            except:
                pass

        # Scroll down
        try:
            driver.execute_script("""
                const w = document.querySelector('[data-widget="searchResultsV2"], [class*="search-result"], [class*="catalog"], [class*="product-list"], [class*="items"], [class*="grid"]');
                if (w) w.scrollTop = w.scrollHeight;
                window.scrollTo(0, document.body.scrollHeight);
            """)
            time.sleep(SCROLL_WAIT)

            if stale_scrolls >= 5:
                # Try small incremental scrolls + Page Down key
                for _ in range(5):
                    driver.execute_script("""
                        const w = document.querySelector('[data-widget="searchResultsV2"]');
                        if (w) w.scrollTop += 400;
                        window.scrollBy(0, 400);
                    """)
                    time.sleep(0.5)
                driver.find_element(By.TAG_NAME, 'body').send_keys(Keys.PAGE_DOWN)
                time.sleep(2)
                stale_scrolls = 0
        except:
            break

    if not all_products:
        return {'error': f'No products found. Title: "{title}"', 'products': []}

    # Phase 2: multi-tab batch detail parse (all marketplaces)
    new_parsed = 0
    new_links = []
    new_indices = []
    for i, p in enumerate(all_products):
        if p['link'] in skip_set:
            continue
        if 0 < p.get('rating', 0) < 4.1:
            continue
        new_links.append(p['link'])
        new_indices.append(i)

    print(f'  Phase 2: {len(new_links)} new products to detail-parse (batch size {TAB_BATCH_SIZE})', file=sys.stderr)

    for batch_start in range(0, len(new_links), TAB_BATCH_SIZE):
        batch_links = new_links[batch_start:batch_start + TAB_BATCH_SIZE]
        batch_indices = new_indices[batch_start:batch_start + TAB_BATCH_SIZE]

        window_handles = []
        tab_handles = []
        try:
            open_tabs_batch(driver, batch_links)
            window_handles = list(driver.window_handles)
            tab_handles = window_handles[1:]

            for j, link in enumerate(batch_links):
                if j >= len(tab_handles):
                    break
                idx = batch_indices[j]
                p = all_products[idx]
                handle = tab_handles[j]

                try:
                    driver.switch_to.window(handle)
                    time.sleep(1)

                    # Retry loop: refresh until page loads or max retries
                    for attempt in range(TAB_MAX_RETRIES):
                        page_source = driver.page_source
                        title = driver.title or ''
                        combined = (title.lower() + ' ' + page_source[:3000].lower())
                        blocked = any(signal in combined for signal in BLOCK_SIGNALS)
                        if not blocked:
                            break
                        print(f'  Bot check on attempt {attempt + 1}/{TAB_MAX_RETRIES}: {link[:60]}', file=sys.stderr)
                        if attempt < TAB_MAX_RETRIES - 1:
                            try:
                                driver.refresh()
                                time.sleep(TAB_RETRY_WAIT)
                            except:
                                break

                    detail = driver.execute_script(EXTRACT_DETAIL_JS)
                    dn = detail.get('name', '') or p['name']
                    if is_bot_name(dn):
                        dn = p['name']
                    dp = normalize_price(detail.get('price', '') or p['price'])
                    dr = normalize_rating(detail.get('rating', 0) or p['rating'])
                    all_products[idx] = {**p, 'name': dn[:200], 'price': dp, 'rating': dr}
                    new_parsed += 1
                except Exception as e:
                    print(f'  Tab detail error: {e}', file=sys.stderr)

            for handle in tab_handles:
                try:
                    driver.switch_to.window(handle)
                    driver.close()
                except:
                    pass
            if window_handles:
                try:
                    driver.switch_to.window(window_handles[0])
                except:
                    pass

            print(f'  Phase 2 batch: {new_parsed} done so far', file=sys.stderr)
        except Exception as e:
            print(f'  Phase 2 batch error: {e}', file=sys.stderr)
            for h in tab_handles:
                try:
                    driver.switch_to.window(h)
                    driver.close()
                except:
                    pass
            if window_handles:
                try:
                    driver.switch_to.window(window_handles[0])
                except:
                    pass

    # Normalize ratings and filter out bot/captcha products and rating < 4.1
    for p in all_products:
        p['rating'] = normalize_rating(p.get('rating', 0))
    all_products = [p for p in all_products if not is_bot_name(p['name']) and not (0 < p['rating'] < 4.1)]

    print(f'  Done: {len(all_products)} products ({cached_count} cached, {new_count_total} new unique, {new_parsed} detailed)', file=sys.stderr)
    # Return only NEW products (not in skip_set)
    new_products = [p for p in all_products if p['link'] not in skip_set]
    return {'error': None, 'products': new_products[:MAX_PRODUCTS * 2]}


PARALLEL_WORKERS = 20


def _create_chrome_driver():
    """Create a new Chrome driver instance."""
    options = uc.ChromeOptions()
    options.add_argument('--no-sandbox')
    options.add_argument('--window-size=1280,720')
    options.add_argument('--lang=ru-RU')
    options.add_argument('--disable-blink-features=AutomationControlled')
    options.add_argument('--disable-gpu')
    options.add_argument('--disable-dev-shm-usage')
    options.add_argument('--disable-features=IsolateOrigins,site-per-process')
    options.add_argument('--no-first-run')
    options.add_argument('--no-default-browser-check')
    options.add_argument('--disable-notifications')
    options.add_argument('--disable-popup-blocking')
    options.add_argument('--disable-extensions')
    options.add_argument('--disable-sync')
    options.add_argument('--disable-background-networking')
    options.add_argument('--disable-breakpad')
    options.add_argument('--disable-component-update')
    options.add_argument('--hide-scrollbars')
    options.add_argument('--mute-audio')
    options.add_argument('--ignore-certificate-errors')
    options.add_argument('--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36')
    profile_dir = os.path.join(os.environ.get('TEMP', '/tmp'), f'mp_chrome_{threading.get_ident()}')
    os.makedirs(profile_dir, exist_ok=True)
    options.add_argument(f'--user-data-dir={profile_dir}')

    import logging
    logging.getLogger('selenium').setLevel(logging.WARNING)
    logging.getLogger('undetected_chromedriver').setLevel(logging.WARNING)

    driver = uc.Chrome(options=options, use_subprocess=True, version_main=149)
    driver.set_page_load_timeout(30)
    try:
        import selenium_stealth
        selenium_stealth.stealth(driver, languages=['ru-RU', 'ru'], vendor='Google Inc.', platform='Win32', webgl_vendor='Intel Inc.', renderer='Intel Iris OpenGL Engine', fix_hairline=True)
    except Exception:
        pass
    return driver


def _price_key(p):
    """Normalize price for comparison: remove spaces, ₽, non-breaking spaces."""
    import re
    s = re.sub(r'[^\d,.]', '', p or '')
    return s


def _refresh_batch_worker(batch):
    """Worker: create own Chrome, visit each link, extract price, return updates + checked links."""
    links, originals_data = batch
    updates = []
    checked = set()

    driver = None
    try:
        driver = _create_chrome_driver()
        driver.set_script_timeout(15)
        driver.get('https://www.google.com')
        time.sleep(0.5)

        for link in links:
            original = originals_data.get(link)
            if not original:
                checked.add(link)
                continue
            try:
                driver.get(link)
                time.sleep(1.5)
                mp = original.get('marketplace', '')
                js = EXTRACT_OZON_FAST_JS if mp and mp.lower() == 'ozon' else EXTRACT_FAST_JS
                dp = driver.execute_script(js)
                dp = normalize_price(dp) if dp else ''
                old_price = original['price']
                old_key = _price_key(old_price)
                new_key = _price_key(dp)
                name_short = original['name'][:40]

                checked.add(link)
                if not dp:
                    print(f'  EMPTY price: {name_short} | old={old_price}', file=sys.stderr)
                elif new_key != old_key:
                    print(f'  PRICE CHANGED: {name_short} | {old_price} -> {dp}', file=sys.stderr)
                    updates.append({
                        'name': original['name'][:200],
                        'price': dp,
                        'rating': original['rating'],
                        'link': link,
                        'marketplace': original.get('marketplace', ''),
                    })
                else:
                    print(f'  SAME: {name_short} | {old_price}', file=sys.stderr)
            except Exception as e:
                print(f'  Worker error: {e}', file=sys.stderr)
                try:
                    driver.quit()
                except:
                    pass
                try:
                    uc.Chrome.__del__ = lambda self: None
                except:
                    pass
                try:
                    time.sleep(1)
                    driver = _create_chrome_driver()
                    driver.get('https://www.google.com')
                    time.sleep(0.5)
                    print(f'  Chrome restarted, continuing...', file=sys.stderr)
                except Exception as e2:
                    print(f'  Chrome restart failed: {e2}', file=sys.stderr)
                    break
    except Exception as e:
        print(f'  Worker init error: {e}', file=sys.stderr)
    finally:
        if driver:
            try:
                driver.quit()
            except:
                pass
            try:
                uc.Chrome.__del__ = lambda self: None
            except:
                pass

    return updates, checked


REFRESH_MAX_RETRIES = 3
BATCH_TIMEOUT = 300  # 5 minutes per batch


def refresh_products(driver, products):
    """Refresh products using multiple parallel Chrome instances with retry for unchecked."""
    updated = []
    product_links = set()
    for p in products:
        product_links.add(p['link'])
    links = list(product_links)
    print(f'  Refresh: {len(links)} products, {PARALLEL_WORKERS} parallel workers', file=sys.stderr)

    originals_data = {}
    for p in products:
        originals_data[p['link']] = {
            'name': p['name'],
            'price': p['price'],
            'rating': p.get('rating', 0),
            'marketplace': p.get('marketplace', ''),
        }

    remaining = set(links)

    for attempt in range(REFRESH_MAX_RETRIES):
        to_process = list(remaining)
        if not to_process:
            break
        if attempt > 0:
            print(f'  Retry {attempt}: {len(to_process)} unchecked products remain', file=sys.stderr)

        batch_size = max(1, len(to_process) // (PARALLEL_WORKERS * 2))
        batches = []
        for i in range(0, len(to_process), batch_size):
            batch_links = to_process[i:i + batch_size]
            batches.append((batch_links, originals_data))

        print(f'  Split into {len(batches)} batches, launching workers...', file=sys.stderr)

        with concurrent.futures.ThreadPoolExecutor(max_workers=PARALLEL_WORKERS) as executor:
            futures = {executor.submit(_refresh_batch_worker, b): b for b in batches}
            done, _ = concurrent.futures.wait(futures.keys(), timeout=BATCH_TIMEOUT)
            for future in done:
                try:
                    batch_updates, batch_checked = future.result(timeout=0)
                    updated.extend(batch_updates)
                    remaining -= batch_checked
                    print(f'  Worker done: +{len(batch_updates)} updates, checked {len(batch_checked)}', file=sys.stderr)
                except Exception as e:
                    print(f'  Worker failed: {e}', file=sys.stderr)
            # Cancel stragglers
            for future in futures:
                if future not in done:
                    future.cancel()
                    print(f'  Worker timed out, cancelled', file=sys.stderr)

    if remaining:
        print(f'  WARNING: {len(remaining)} products still unchecked after {REFRESH_MAX_RETRIES} retries', file=sys.stderr)

    print(f'  Refresh done: {len(updated)}/{len(links)} products changed, {len(links) - len(remaining)}/{len(links)} checked', file=sys.stderr)
    return {'error': None, 'products': updated}


def add_single_product(driver, url):
    """Parse a single product URL and return its data."""
    # Detect marketplace from URL
    marketplace_name = ''
    marketplace_key = ''
    for mp, config in MARKETPLACES.items():
        if config['domain'] in url:
            marketplace_name = config['name']
            marketplace_key = mp
            break
    if not marketplace_name:
        return {'error': 'Unknown marketplace', 'product': None}
    # Warm-up
    try:
        driver.get('https://www.google.com')
        time.sleep(1)
    except:
        pass
    # Avito-specific: homepage + accept cookies before target URL
    if marketplace_key == 'avito':
        try:
            driver.get('https://www.avito.ru')
            time.sleep(3)
            try:
                cookie_btn = driver.find_element(By.XPATH, "//button[contains(text(),'Принять') or contains(text(),'Согласен') or contains(text(),'Хорошо')]")
                if cookie_btn.is_displayed():
                    cookie_btn.click()
                    time.sleep(1)
            except:
                pass
        except Exception as e:
            print(f'  Avito homepage warm-up warning: {e}', file=sys.stderr)
    driver.get(url)
    time.sleep(3)
    # Check for blocks
    page_source = driver.page_source
    title = driver.title or ''
    combined = (title.lower() + ' ' + page_source[:3000].lower())
    for signal in BLOCK_SIGNALS:
        if signal in combined:
            return {'error': f'Blocked: {signal}', 'product': None}
    # Extract product details
    detail = driver.execute_script(EXTRACT_OZON_DETAIL_JS if marketplace_key == 'ozon' else EXTRACT_DETAIL_JS)
    name = detail.get('name', '').strip()
    if not name:
        return {'error': 'Could not extract product name', 'product': None}
    if is_bot_name(name):
        return {'error': 'Product name looks like bot/captcha content', 'product': None}
    price = detail.get('price', '') or ''
    if price:
        price = normalize_price(price)
    rating = normalize_rating(detail.get('rating', 0))
    return {
        'error': None,
        'product': {
            'name': name[:200],
            'price': price,
            'link': url,
            'marketplace': marketplace_name,
            'rating': rating,
        }
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'Usage: python_worker.py <marketplace> <url> [skip_links_json]', 'products': []}, ensure_ascii=False))
        return

    mode = sys.argv[1]
    result = {}
    driver = None

    if mode == 'add_product':
        if len(sys.argv) < 3:
            print(json.dumps({'error': 'Usage: python_worker.py add_product <url>', 'product': None}, ensure_ascii=False))
            return
        product_url = sys.argv[2]

        import logging
        logging.getLogger('selenium').setLevel(logging.WARNING)
        logging.getLogger('undetected_chromedriver').setLevel(logging.WARNING)

        options = uc.ChromeOptions()
        options.add_argument('--no-sandbox')
        options.add_argument('--window-size=1280,720')
        options.add_argument('--lang=ru-RU')
        options.add_argument('--disable-blink-features=AutomationControlled')
        options.add_argument('--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36')

        profile_dir = os.path.join(os.environ.get('TEMP', '/tmp'), 'mp_chrome_profile')
        os.makedirs(profile_dir, exist_ok=True)
        options.add_argument(f'--user-data-dir={profile_dir}')

        driver = None
        result = {'error': 'Unknown error', 'product': None}
        try:
            driver = uc.Chrome(options=options, use_subprocess=True, version_main=149)
            try:
                import selenium_stealth
                selenium_stealth.stealth(driver, languages=['ru-RU', 'ru'], vendor='Google Inc.', platform='Win32', webgl_vendor='Intel Inc.', renderer='Intel Iris OpenGL Engine', fix_hairline=True)
            except Exception:
                pass
            result = add_single_product(driver, product_url)
        except Exception as e:
            result = {'error': str(e), 'product': None}
        finally:
            if driver:
                try: driver.quit()
                except: pass
                try: uc.Chrome.__del__ = lambda self: None
                except: pass

        print(json.dumps(result, ensure_ascii=False))
        return

    if mode == 'refresh':
        if len(sys.argv) < 3:
            print(json.dumps({'error': 'Usage: python_worker.py refresh <products_json_file>', 'products': []}, ensure_ascii=False))
            return
        products_file = sys.argv[2]
        with open(products_file, 'r', encoding='utf-8') as f:
            products = json.load(f)
        
        options = uc.ChromeOptions()
        options.add_argument('--no-sandbox')
        options.add_argument('--window-size=1920,1080')
        options.add_argument('--lang=ru-RU')
        options.add_argument('--disable-blink-features=AutomationControlled')

        driver = None
        result = {'error': 'Unknown error', 'products': []}

        try:
            import logging
            logging.getLogger('selenium').setLevel(logging.WARNING)
            logging.getLogger('undetected_chromedriver').setLevel(logging.WARNING)

            driver = uc.Chrome(options=options, use_subprocess=True, version_main=149)

            try:
                import selenium_stealth
                selenium_stealth.stealth(
                    driver,
                    languages=['ru-RU', 'ru'],
                    vendor='Google Inc.',
                    platform='Win32',
                    webgl_vendor='Intel Inc.',
                    renderer='Intel Iris OpenGL Engine',
                    fix_hairline=True,
                )
            except Exception:
                pass

            result = refresh_products(driver, products)
        except Exception as e:
            result = {'error': str(e), 'products': []}
        finally:
            if driver:
                try:
                    driver.quit()
                except:
                    pass
                try:
                    original_del = uc.Chrome.__del__
                    uc.Chrome.__del__ = lambda self: None
                except:
                    pass

    if mode == 'refresh':
        print(json.dumps(result, ensure_ascii=False))
        return

    # On error in parse mode, save a screenshot for debugging (especially for YM blocks)
    if result.get('error') and driver:
        try:
            import tempfile
            sp = os.path.join(tempfile.gettempdir(), f'mp_error_{mp}_{int(time.time())}.png')
            driver.save_screenshot(sp)
            sys.stderr.write(f'  Error screenshot saved: {sp}\n')
        except:
            pass

    if len(sys.argv) < 3:
        print(json.dumps({'error': 'Usage: python_worker.py <marketplace> <url> [skip_links_json]', 'products': []}, ensure_ascii=False))
        return

    mp = sys.argv[1]
    url = sys.argv[2]
    skip_links = json.loads(sys.argv[3]) if len(sys.argv) > 3 else []

    if mp not in MARKETPLACES:
        print(json.dumps({'error': f'Unknown marketplace: {mp}', 'products': []}, ensure_ascii=False))
        return

    config = MARKETPLACES[mp]

    options = uc.ChromeOptions()
    options.add_argument('--no-sandbox')
    options.add_argument('--window-size=1920,1080')
    options.add_argument('--lang=ru-RU')
    options.add_argument('--disable-blink-features=AutomationControlled')
    options.add_argument('--disable-gpu')
    options.add_argument('--disable-dev-shm-usage')
    options.add_argument('--disable-features=IsolateOrigins,site-per-process')
    options.add_argument('--disable-web-security')
    options.add_argument('--no-first-run')
    options.add_argument('--no-default-browser-check')
    options.add_argument('--disable-notifications')
    options.add_argument('--disable-popup-blocking')
    options.add_argument('--disable-extensions')
    options.add_argument('--disable-sync')
    options.add_argument('--disable-background-networking')
    options.add_argument('--disable-breakpad')
    options.add_argument('--disable-component-update')
    options.add_argument('--hide-scrollbars')
    options.add_argument('--mute-audio')
    options.add_argument('--ignore-certificate-errors')
    options.add_argument(f'--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36')
    # Persistent profile so YM doesn't see a fresh browser every time
    profile_dir = os.path.join(os.environ.get('TEMP', '/tmp'), 'mp_chrome_profile')
    os.makedirs(profile_dir, exist_ok=True)
    options.add_argument(f'--user-data-dir={profile_dir}')

    for _retry in range(3):
        driver = None
        try:
            import logging
            logging.getLogger('selenium').setLevel(logging.WARNING)
            logging.getLogger('undetected_chromedriver').setLevel(logging.WARNING)

            driver = uc.Chrome(options=options, use_subprocess=True, version_main=149)

            # selenium-stealth patches to hide automation traces
            try:
                import selenium_stealth
                selenium_stealth.stealth(
                    driver,
                    languages=['ru-RU', 'ru'],
                    vendor='Google Inc.',
                    platform='Win32',
                    webgl_vendor='Intel Inc.',
                    renderer='Intel Iris OpenGL Engine',
                    fix_hairline=True,
                )
            except Exception:
                pass

            # Warm up: navigate to google.com first to stabilize browser
            try:
                driver.get('https://www.google.com')
                time.sleep(2)
            except:
                pass

            result = parse_marketplace(driver, mp, config, url, skip_links)
            break
        except Exception as e:
            err_str = str(e)
            result = {'error': err_str, 'products': []}
            if _retry < 2 and ('invalid session id' in err_str.lower() or 'target window already closed' in err_str.lower() or 'no such window' in err_str.lower() or 'web view not found' in err_str.lower() or 'connection disconnected' in err_str.lower()):
                sys.stderr.write('  Chrome crashed (attempt ' + str(_retry + 1) + '/3), restarting...\n')
                if driver:
                    try: driver.quit()
                    except: pass
                time.sleep(3)
                continue
            else:
                break
        finally:
            if driver:
                try:
                    driver.quit()
                except:
                    pass
                # Prevent OSError in __del__ during GC/interpreter shutdown
                try:
                    # Replace __del__ with no-op on the class itself
                    original_del = uc.Chrome.__del__
                    uc.Chrome.__del__ = lambda self: None
                except:
                    pass

    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
