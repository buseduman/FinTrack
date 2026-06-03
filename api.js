// ===================== BORSA TAKİP — API MODULE ===================== //
// Döviz & Madenler : Truncgil (birincil, CORS yok) + Yahoo Finance (yedek)
// BIST Hisseleri   : TradingView Scanner (800+ hisse, tek istekte)
// Haberler         : TRT Haber RSS + Finnhub

// ── Sabitler ──────────────────────────────────────────────────────────
const FINNHUB_KEY  = 'd6k1db9r01qkvh5rpnogd6k1db9r01qkvh5rpnp0';
const FINNHUB_URL  = 'https://finnhub.io/api/v1';
const YF_PROXY     = 'https://corsproxy.io/?';
const YF_API       = 'https://query1.finance.yahoo.com/v7/finance/quote';
const TRUNCGIL_URL = 'https://finans.truncgil.com/v3/today.json';

const OZ_TO_GRAM  = 31.1035;   // Troy ons → gram
const CEYREK_GRAM = 1.6065;    // Türk çeyrek altını ağırlığı (gram)

// ── Favoriler ─────────────────────────────────────────────────────────
let favoritesList = [];

/**
 * Veri tabanından favorileri belleğe yükler.
 */
async function loadFavoritesFromDB() {
    try {
        favoritesList = await getFavorites();
    } catch (e) {
        console.error('Favoriler veri tabanından yüklenemedi:', e);
        favoritesList = [];
    }
}

async function toggleFavorite(symbol, name) {
    const idx = favoritesList.findIndex(f => f.symbol === symbol);
    if (idx > -1) {
        favoritesList.splice(idx, 1);
        try {
            await removeFavorite(symbol);
        } catch (e) {
            console.error('Favori silinirken hata oluştu:', e);
        }
    } else {
        const item = { symbol, name };
        favoritesList.push(item);
        try {
            await addFavorite(item);
        } catch (e) {
            console.error('Favori eklenirken hata oluştu:', e);
        }
    }
}

async function setAlarm(symbol, basePrice, targetPct) {
    const idx = favoritesList.findIndex(f => f.symbol === symbol);
    if (idx > -1) {
        favoritesList[idx].basePrice = basePrice;
        favoritesList[idx].targetPct = targetPct;
        try {
            await addFavorite(favoritesList[idx]);
        } catch (e) {
            console.error('Alarm güncellenirken hata oluştu:', e);
        }
    }
}

// ── Truncgil Cache ─────────────────────────────────────────────────────
let truncgilCache     = null;
let truncgilCacheTime = 0;
let truncgilPromise   = null;

async function getTruncgilData() {
    const now = Date.now();
    if (truncgilCache && (now - truncgilCacheTime < 55000)) return truncgilCache;
    if (truncgilPromise) return truncgilPromise;

    truncgilPromise = (async () => {
        try {
            const r = await fetch(TRUNCGIL_URL, { cache: 'no-store' });
            if (!r.ok) throw new Error(r.status);
            truncgilCache     = await r.json();
            truncgilCacheTime = Date.now();
            truncgilPromise   = null;
            return truncgilCache;
        } catch (e) {
            console.warn('Truncgil hatası:', e.message);
            truncgilPromise = null;
            return truncgilCache || null;
        }
    })();
    return truncgilPromise;
}

const parseNum = str => parseFloat((str || '0').replace(/\./g, '').replace(',', '.'));
const parsePct = str => parseFloat((str || '0').replace('%', '').replace(',', '.'));

// ── Yahoo Finance ──────────────────────────────────────────────────────
async function fetchYFQuotes(yfSymbols) {
    if (!yfSymbols || yfSymbols.length === 0) return [];
    const url = `${YF_API}?symbols=${yfSymbols.join(',')}&lang=en&region=US`;
    // 1. doğrudan
    try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok) {
            const d = await r.json();
            if (d?.quoteResponse?.result?.length) return d.quoteResponse.result;
        }
    } catch (_) {}
    // 2. CORS proxy
    try {
        const r2 = await fetch(YF_PROXY + encodeURIComponent(url), { cache: 'no-store' });
        if (!r2.ok) throw new Error(r2.status);
        const d2 = await r2.json();
        if (d2?.quoteResponse?.result) return d2.quoteResponse.result;
        if (d2?.contents) {
            const inner = JSON.parse(d2.contents);
            return inner?.quoteResponse?.result || [];
        }
    } catch (e) {
        console.warn('YF proxy hatası:', e.message);
    }
    return [];
}

// ── BIST Hisse Cache (TradingView) ────────────────────────────────────
let tvCache     = null;
let tvCacheTime = 0;
let tvPromise   = null;

async function getTurkeyStocksBulk() {
    const now = Date.now();
    if (tvCache && (now - tvCacheTime < 55000)) return tvCache;
    if (tvPromise) return tvPromise;

    tvPromise = (async () => {
        try {
            const req = await fetch('https://scanner.tradingview.com/turkey/scan', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: JSON.stringify({
                    filter:  [{ left: 'exchange', operation: 'equal', right: 'BIST' }],
                    options: { lang: 'tr' },
                    markets: ['turkey'],
                    symbols: { query: { types: [] }, tickers: [] },
                    columns: ['name', 'close', 'change', 'change_abs'],
                    sort:    { sortBy: 'volume', sortOrder: 'desc' },
                    range:   [0, 800]
                })
            });
            const res = await req.json();
            const allQuotes = {};
            if (res?.data) {
                res.data.forEach(item => {
                    allQuotes[item.d[0] + '.IS'] = {
                        c: item.d[1] || 0,
                        dp: item.d[2] || 0,
                        d:  item.d[3] || 0
                    };
                });
            }
            tvCache     = allQuotes;
            tvCacheTime = Date.now();
            tvPromise   = null;
            return allQuotes;
        } catch (e) {
            console.error('TradingView BIST hatası:', e);
            tvPromise = null;
            return tvCache || {};
        }
    })();
    return tvPromise;
}

// ── Ana Fiyat Sorgulama ────────────────────────────────────────────────
/**
 * Verilen iç sembol için anlık fiyat döner.
 * @returns {{ c: number, dp: number, d: number }}
 */
async function fetchQuote(symbol) {

    // ── Dövizler (Truncgil birincil) ────────────────────────────────
    const CURRENCY_MAP = {
        'USD/TRY': 'USD',
        'EUR/TRY': 'EUR',
        'GBP/TRY': 'GBP',
        'CHF/TRY': 'CHF',
    };

    if (CURRENCY_MAP[symbol]) {
        const key  = CURRENCY_MAP[symbol];
        const data = await getTruncgilData();
        if (data && data[key]) {
            const price  = parseNum(data[key].Buying);
            const change = parsePct(data[key].Change);
            return { c: price, dp: change, d: price * (change / 100) };
        }
        // Yahoo Finance yedek
        const yfKey  = key === 'JPY' ? 'JPYTRY=X' : `${key}TRY=X`;
        const results = await fetchYFQuotes([yfKey]);
        if (results[0]) return { c: results[0].regularMarketPrice, dp: results[0].regularMarketChangePercent, d: results[0].regularMarketChange };
        return { c: 0 };
    }

    // ── Değerli Madenler (Truncgil birincil) ────────────────────────
    const METAL_KEYS = {
        'GLD-GR':  'gram-altin',
        'GLD-CY':  'ceyrek-altin',
        'SLV-GR':  'gumus',
    };

    if (METAL_KEYS[symbol]) {
        const key  = METAL_KEYS[symbol];
        const data = await getTruncgilData();
        if (data && data[key]) {
            const price  = parseNum(data[key].Buying);
            const change = parsePct(data[key].Change);
            return { c: price, dp: change, d: price * (change / 100) };
        }
        return { c: 0 };
    }

    // ── Kripto (Yahoo Finance) ───────────────────────────────────────
    const CRYPTO_MAP = {
        'BTC-TRY': 'BTC-TRY',
        'ETH-TRY': 'ETH-TRY',
        'BTC-USD': 'BTC-USD',
        'ETH-USD': 'ETH-USD',
    };

    if (CRYPTO_MAP[symbol]) {
        const results = await fetchYFQuotes([CRYPTO_MAP[symbol]]);
        if (results[0]) return { c: results[0].regularMarketPrice, dp: results[0].regularMarketChangePercent, d: results[0].regularMarketChange };
        return { c: 0 };
    }

    // ── BIST Hisseleri (.IS) ─────────────────────────────────────────
    if (symbol.endsWith('.IS')) {
        const bulk = await getTurkeyStocksBulk();
        if (bulk && bulk[symbol] && bulk[symbol].c > 0) return bulk[symbol];
        // Yahoo Finance bireysel yedek
        try {
            const results = await fetchYFQuotes([symbol]);
            if (results[0]?.regularMarketPrice > 0) {
                const r = results[0];
                return { c: r.regularMarketPrice, dp: r.regularMarketChangePercent, d: r.regularMarketChange };
            }
        } catch (_) {}
        return { c: 0 };
    }

    // ── Diğer semboller (Yahoo Finance) ─────────────────────────────
    try {
        const results = await fetchYFQuotes([symbol]);
        if (results[0]) return { c: results[0].regularMarketPrice, dp: results[0].regularMarketChangePercent, d: results[0].regularMarketChange };
    } catch (e) {
        console.error(`fetchQuote(${symbol}):`, e);
    }
    return { c: 0 };
}

// ── Haberler ───────────────────────────────────────────────────────────
async function fetchTurkeyNews() {
    try {
        const rssUrl  = 'https://www.trthaber.com/ekonomi_articles.rss';
        const response = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`);
        const data = await response.json();
        if (data?.items) {
            return data.items.slice(0, 10).map(item => ({
                headline: item.title,
                summary:  item.description.replace(/<[^>]*>?/gm, '').replace(/&nbsp;/g, ' ').trim(),
                url:      item.link,
                image:    item.enclosure?.link || item.thumbnail,
                source:   'TRT Haber Ekonomi',
                datetime: new Date(item.pubDate).getTime() / 1000
            }));
        }
        return [];
    } catch (e) {
        console.error('TRT Haber hatası:', e);
        return [];
    }
}

async function fetchMarketNews() {
    try {
        const r    = await fetch(`${FINNHUB_URL}/news?category=general&token=${FINNHUB_KEY}`);
        const data = await r.json();
        return data.slice(0, 10);
    } catch (e) {
        console.error('Finnhub haber hatası:', e);
        return [];
    }
}

// ── Grafik Geçmiş Verisi ───────────────────────────────────────────────
async function fetchHistoricalData(symbol, range) {
    // Anlık fiyat al, üzerinden simüle geçmiş üret
    try {
        const q = await fetchQuote(symbol);
        return generateMockHistoricalData(q?.c || 100, range);
    } catch (_) {
        return generateMockHistoricalData(100, range);
    }
}

function generateMockHistoricalData(basePrice = 100, range = 'D') {
    const config = {
        D: { points: 96, step: 900,       variation: 0.003 },
        W: { points: 28, step: 21600,     variation: 0.005 },
        M: { points: 30, step: 86400,     variation: 0.007 },
        Y: { points: 52, step: 86400 * 7, variation: 0.02  }
    };
    const { points, step, variation } = config[range] || config.M;
    const prices = [], timestamps = [];
    const now    = Math.floor(Date.now() / 1000);
    let cp       = basePrice;

    for (let i = 0; i < points; i++) {
        prices.unshift(cp);
        timestamps.unshift(now - i * step);
        const change = (Math.random() * variation * 2 - variation) * basePrice;
        cp = Math.max(cp - change, basePrice * 0.3);
    }
    return { s: 'ok', c: prices, t: timestamps };
}
