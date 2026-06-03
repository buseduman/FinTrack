// ===================== DOM Elements ===================== //
const authOverlay      = document.getElementById('auth-overlay');
const appWrapper       = document.getElementById('app-wrapper');
const authForm         = document.getElementById('auth-form');
const toggleAuthBtn    = document.getElementById('toggle-auth');
const authTitle        = document.getElementById('auth-title');
const authSubmitBtn    = document.getElementById('auth-submit-btn');
const logoutBtn        = document.getElementById('logout-btn');
const currentUsername  = document.getElementById('current-username');

const navItems          = document.querySelectorAll('.nav-item');
const views             = document.querySelectorAll('.view');
const currentDateSpan   = document.getElementById('current-date');
const portfolioCardsContainer = document.getElementById('portfolio-cards');
const mainChartCanvas   = document.getElementById('mainChart');
const chartFilters      = document.querySelectorAll('.filter-btn');

// ===================== App State ===================== //
let isLoginMode       = true;
let currentUser       = null;
let currentChart      = null;
let activeChartSymbol = 'THYAO.IS';

// ===================== App Init ===================== //
async function initApp() {
    try {
        await initDB();
        // Veri tabanından kullanıcı oturumunu yükle
        currentUser = await getSetting('borsa_user');
        // Veri tabanından favorileri belleğe yükle
        await loadFavoritesFromDB();
    } catch (e) {
        console.error('Veri tabanı başlatılamadı, bellek modunda devam ediliyor:', e);
    }
    checkAuth();
    setupEventListeners();
    updateDate();
    setInterval(updateDate, 60000);
    startLivePricePolling();
}

// ===================== Auth ===================== //
function checkAuth() {
    if (currentUser) {
        currentUsername.textContent = currentUser.email.split('@')[0];
        showApp();
        loadDashboardData();
    } else {
        showAuth();
    }
}

function showAuth() {
    authOverlay.classList.add('active');
    appWrapper.style.display = 'none';
}

function showApp() {
    authOverlay.classList.remove('active');
    appWrapper.style.display = 'flex';
}

// ===================== Event Listeners ===================== //
function setupEventListeners() {
    // Auth toggle
    toggleAuthBtn.addEventListener('click', (e) => {
        e.preventDefault();
        isLoginMode = !isLoginMode;
        if (isLoginMode) {
            authTitle.textContent = 'Giriş Yap';
            authSubmitBtn.textContent = 'Giriş Yap';
            toggleAuthBtn.parentElement.innerHTML = 'Hesabınız yok mu? <a href="#" id="toggle-auth">Kayıt Ol</a>';
        } else {
            authTitle.textContent = 'Kayıt Ol';
            authSubmitBtn.textContent = 'Kayıt Ol';
            toggleAuthBtn.parentElement.innerHTML = 'Zaten hesabınız var mı? <a href="#" id="toggle-auth">Giriş Yap</a>';
        }
        document.getElementById('toggle-auth').addEventListener('click', arguments.callee);
    });

    // Auth submit
    authForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email    = document.getElementById('auth-email').value;
        const password = document.getElementById('auth-password').value;
        if (email && password) {
            const user = { email };
            try {
                await setSetting('borsa_user', user);
            } catch (err) {
                console.error('Kullanıcı veri tabanına kaydedilemedi:', err);
            }
            currentUser = user;
            currentUsername.textContent = email.split('@')[0];
            createToast('Başarıyla giriş yapıldı!', 'success');
            showApp();
            loadDashboardData();
        }
    });

    // Logout
    logoutBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            await deleteSetting('borsa_user');
        } catch (err) {
            console.error('Kullanıcı çıkışı veri tabanından silinemedi:', err);
        }
        currentUser = null;
        showAuth();
    });

    // Navigation
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(nav => nav.classList.remove('active'));
            views.forEach(view => {
                view.classList.remove('active');
                view.style.display = 'none';
            });
            item.classList.add('active');
            const targetId   = item.getAttribute('data-target');
            const targetView = document.getElementById('view-' + targetId);
            if (targetView) {
                targetView.classList.add('active');
                targetView.style.display = 'block';
            }
            if (targetId === 'dashboard')          loadDashboardData();
            if (targetId === 'news')               loadNewsData();
            if (targetId === 'portfolio-settings') loadFavoritesData();
        });
    });

    // Chart range filters
    chartFilters.forEach(btn => {
        btn.addEventListener('click', () => {
            chartFilters.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            renderChartForSymbol(activeChartSymbol, btn.getAttribute('data-range'));
        });
    });

    // Global search
    const globalSearchInput = document.getElementById('global-search');
    globalSearchInput.addEventListener('input', (e) => {
        const val        = e.target.value.trim().toUpperCase();
        const activeView = document.querySelector('.view.active').id;
        let containers   = [];
        if (activeView === 'view-dashboard')          containers = ['metals-cards', 'portfolio-cards'];
        else if (activeView === 'view-portfolio-settings') containers = ['favorites-cards'];

        containers.forEach(cid => {
            document.querySelectorAll(`#${cid} .portfolio-card`).forEach(card => {
                const name   = card.getAttribute('data-name').toUpperCase();
                const symbol = card.getAttribute('data-symbol').toUpperCase();
                card.style.display = (name.includes(val) || symbol.includes(val)) ? 'block' : 'none';
            });
        });
    });

    globalSearchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            const activeView = document.querySelector('.view.active').id;
            if (activeView !== 'view-dashboard' && activeView !== 'view-portfolio-settings') {
                document.querySelector('[data-target="dashboard"]').click();
                setTimeout(() => globalSearchInput.dispatchEvent(new Event('input')), 100);
            }
        }
    });
}

// ===================== Dashboard ===================== //
let allAssetsInitialized = false;
let metalsCache = [];
let stocksCache = [];

async function loadDashboardData() {
    portfolioCardsContainer.innerHTML = '<div class="glass-card skeleton-card">Veriler yükleniyor...</div>';
    const metalsContainer = document.getElementById('metals-cards');
    if (metalsContainer) metalsContainer.innerHTML = '<div class="glass-card skeleton-card">Veriler yükleniyor...</div>';

    if (!allAssetsInitialized) {
        metalsCache = [
            // Dövizler
            { symbol: 'USD/TRY', name: 'Dolar / TL' },
            { symbol: 'EUR/TRY', name: 'Euro / TL' },
            { symbol: 'GBP/TRY', name: 'Sterlin / TL' },
            { symbol: 'CHF/TRY', name: 'İsviçre Frangı / TL' },
            // Kıymetli Madenler
            { symbol: 'GLD-GR',   name: 'Gram Altın' },
            { symbol: 'GLD-CY',   name: 'Çeyrek Altın' },
            { symbol: 'SLV-GR',   name: 'Gram Gümüş' },
            // Kripto
            { symbol: 'BTC-TRY',  name: 'Bitcoin / TL' },
            { symbol: 'ETH-TRY',  name: 'Ethereum / TL' },
        ];
        if (typeof TR_STOCKS !== 'undefined') {
            TR_STOCKS.forEach(s => stocksCache.push({ symbol: s.s, name: s.n }));
        }
        stocksCache.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
        allAssetsInitialized = true;
    }

    // Değerli madenleri/kurları asenkron yükle ve hemen göster
    const loadMetalsTask = (async () => {
        try {
            const metalQuotes = await Promise.all(metalsCache.map(item => fetchQuote(item.symbol)));
            let metalsHTML = '';
            metalsCache.forEach((item, i) => {
                const q = metalQuotes[i];
                if (q && q.c) metalsHTML += createCardHTML(item.name, item.symbol, q.c, q.dp, item.symbol);
            });
            if (metalsContainer) {
                metalsContainer.innerHTML = metalsHTML;
                attachCardEvents(metalsContainer);
            }
        } catch (err) {
            console.error('Madenler yüklenirken hata oluştu:', err);
            if (metalsContainer) metalsContainer.innerHTML = '<div class="glass-card error-card">Maden verileri alınamadı.</div>';
        }
    })();

    // BIST Hisselerini asenkron yükle ve hemen göster
    const loadStocksTask = (async () => {
        try {
            const stockQuotes = await Promise.all(stocksCache.map(item => fetchQuote(item.symbol)));
            let stocksHTML = '';
            stocksCache.forEach((item, i) => {
                const q = stockQuotes[i];
                if (q && q.c) stocksHTML += createCardHTML(item.name, item.symbol, q.c, q.dp, item.symbol);
            });
            portfolioCardsContainer.innerHTML = stocksHTML;
            attachCardEvents(portfolioCardsContainer);
        } catch (err) {
            console.error('Hisseler yüklenirken hata oluştu:', err);
            portfolioCardsContainer.innerHTML = '<div class="glass-card error-card">Hisse senedi verileri alınamadı.</div>';
        }
    })();

    // Her iki grup bittiğinde ek işlemleri yap
    Promise.all([loadMetalsTask, loadStocksTask]).then(() => {
        const val = document.getElementById('global-search').value.trim().toUpperCase();
        if (val) document.getElementById('global-search').dispatchEvent(new Event('input'));

        const initialRange = document.querySelector('.filter-btn.active').getAttribute('data-range');
        renderChartForSymbol(activeChartSymbol, initialRange);
    });
}

// ===================== Card HTML ===================== //
function createCardHTML(title, ticker, price, dp, actualSymbol) {
    const isUp       = dp >= 0;
    const iconClass  = isUp ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down';
    const colorCode  = isUp ? 'var(--trend-up)' : 'var(--trend-down)';
    const formattedPrice = '₺' + parseFloat(price).toFixed(2);

    const favObj     = favoritesList.find(f => f.symbol === actualSymbol);
    const isFav      = !!favObj;
    const hasAlarm   = isFav && favObj.targetPct !== null && favObj.targetPct !== undefined;
    const heartIcon  = isFav ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
    const heartColor = isFav ? '#ef4444' : 'var(--text-secondary)';
    const bellColor  = hasAlarm ? '#10b981' : '#f59e0b';

    return `
        <div class="glass-card portfolio-card" style="cursor:pointer;" data-symbol="${actualSymbol}" data-name="${title}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1rem;">
                <div>
                    <h3 style="font-size:1.1rem;font-weight:500;">${title}</h3>
                    <span class="text-secondary text-sm">${ticker}</span>
                </div>
                <div style="display:flex;gap:0.5rem;align-items:center;">
                    ${isFav ? `<button class="icon-btn alarm-btn" data-symbol="${actualSymbol}" data-price="${price}" title="Değişim Alarmı Kur" style="color:${bellColor};padding:0.25rem;font-size:1.1rem;transition:color 0.3s;"><i class="fa-solid fa-bell"></i></button>` : ''}
                    <button class="icon-btn fav-btn" data-symbol="${actualSymbol}" data-name="${title}" style="color:${heartColor};padding:0;margin-right:0.25rem;">
                        <i class="${heartIcon}"></i>
                    </button>
                    <div class="price-change-badge" style="color:${colorCode};background:${isUp ? 'var(--trend-up-bg)' : 'var(--trend-down-bg)'};padding:0.25rem 0.5rem;border-radius:6px;font-size:0.85rem;font-weight:600;display:flex;align-items:center;gap:0.3rem;">
                        <i class="fa-solid ${iconClass}"></i> <span class="dp-val">${Math.abs(dp).toFixed(2)}</span>%
                    </div>
                </div>
            </div>
            <div class="price-display" style="font-size:1.8rem;font-weight:700;">${formattedPrice}</div>
        </div>
    `;
}

// ===================== Card Events ===================== //
function attachCardEvents(container) {
    container.querySelectorAll('.portfolio-card').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('.fav-btn') || e.target.closest('.alarm-btn')) return;
            const sym      = card.getAttribute('data-symbol');
            const dispName = card.getAttribute('data-name');
            document.getElementById('main-chart-title').textContent = `${dispName} Detaylı Analiz`;
            const activeRange = document.querySelector('.filter-btn.active').getAttribute('data-range');
            renderChartForSymbol(sym, activeRange);
        });
    });

    container.querySelectorAll('.fav-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const symbol = btn.getAttribute('data-symbol');
            const name   = btn.getAttribute('data-name');
            toggleFavorite(symbol, name);
            const icon = btn.querySelector('i');
            if (icon.classList.contains('fa-solid')) {
                icon.classList.replace('fa-solid', 'fa-regular');
                btn.style.color = 'var(--text-secondary)';
                const bell = btn.closest('.portfolio-card').querySelector('.alarm-btn');
                if (bell) bell.remove();
                if (document.querySelector('.view.active').id === 'view-portfolio-settings') {
                    const card = btn.closest('.portfolio-card');
                    if (card) card.remove();
                    if (favoritesList.length === 0) {
                        document.getElementById('favorites-cards').innerHTML = '<p class="text-secondary" style="padding:1rem;">Henüz favori varlığınız yok.</p>';
                    }
                }
            } else {
                icon.classList.replace('fa-regular', 'fa-solid');
                btn.style.color = '#ef4444';
                createToast(`${symbol} takip listesine eklendi.`, 'success');
            }
        });
    });

    container.querySelectorAll('.alarm-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const symbol       = btn.getAttribute('data-symbol');
            const currentPrice = parseFloat(btn.getAttribute('data-price'));
            const targetPct    = prompt(`${symbol} için güncel fiyat: ₺${currentPrice.toFixed(2)}\n\nYüzde kaçlık değişimde BİLDİRİM almak istiyorsunuz?\n(Örnek: +5 için 5 yazın, -5 için -5 yazın)`, '');
            if (targetPct !== null && targetPct.trim() !== '' && !isNaN(targetPct)) {
                setAlarm(symbol, currentPrice, parseFloat(targetPct));
                btn.style.color = '#10b981';
                createToast(`${symbol} için %${targetPct} hareket alarmı kuruldu.`, 'success');
            }
        });
    });
}

// ===================== Chart ===================== //
async function renderChartForSymbol(symbol, range) {
    activeChartSymbol = symbol;
    const data = await fetchHistoricalData(symbol, range);
    if (!data || data.s === 'no_data' || !data.c) {
        if (currentChart) currentChart.destroy();
        return;
    }

    const prices     = data.c;
    const timestamps = data.t.map(ts => {
        const d = new Date(ts * 1000);
        return range === 'D' ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString();
    });

    const isUp        = prices[prices.length - 1] >= prices[0];
    const lineColor   = isUp ? '#10b981' : '#ef4444';
    const gradientCol = isUp ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)';
    const ctx         = mainChartCanvas.getContext('2d');
    const gradient    = ctx.createLinearGradient(0, 0, 0, 300);
    gradient.addColorStop(0, gradientCol);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');

    if (currentChart) currentChart.destroy();

    currentChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: timestamps,
            datasets: [{
                label: 'Fiyat',
                data: prices,
                borderColor: lineColor,
                backgroundColor: gradient,
                borderWidth: 2,
                pointRadius: 0,
                pointHoverRadius: 6,
                fill: true,
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    mode: 'index', intersect: false,
                    backgroundColor: 'rgba(22,27,34,0.9)',
                    titleColor: '#8b949e', bodyColor: '#f0f6fc',
                    borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1
                }
            },
            scales: {
                x: { grid: { display: false, drawBorder: false }, ticks: { color: '#8b949e', maxTicksLimit: 8 } },
                y: { grid: { color: 'rgba(255,255,255,0.05)', drawBorder: false }, ticks: { color: '#8b949e' } }
            },
            interaction: { mode: 'nearest', axis: 'x', intersect: false }
        }
    });
}

// ===================== News ===================== //
async function loadNewsData() {
    const trContainer     = document.getElementById('tr-news-container');
    const globalContainer = document.getElementById('global-news-container');

    const gridStyle = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:1.5rem;';
    if (trContainer)     { trContainer.innerHTML     = '<div class="glass-card skeleton-card">Haberler yükleniyor...</div>'; trContainer.style.cssText     = gridStyle; }
    if (globalContainer) { globalContainer.innerHTML = '<div class="glass-card skeleton-card">Haberler yükleniyor...</div>'; globalContainer.style.cssText = gridStyle; }

    const [trNews, globalNews] = await Promise.all([fetchTurkeyNews(), fetchMarketNews()]);
    if (trContainer)     trContainer.innerHTML     = renderNewsHtml(trNews,    'Türkiye piyasalarına ait güncel haber bulunamadı.');
    if (globalContainer) globalContainer.innerHTML = renderNewsHtml(globalNews, 'Küresel güncel haber bulunamadı.');
}

function renderNewsHtml(newsArray, emptyMessage) {
    if (!newsArray || newsArray.length === 0) {
        return `<p class="text-secondary" style="grid-column:1/-1;">${emptyMessage}</p>`;
    }
    return newsArray.map(item => {
        const imgParams = item.image
            ? `background-image:url('${item.image}');background-size:cover;background-position:center;border-radius:8px;margin-bottom:1rem;height:150px;`
            : 'display:none;';
        const d = new Date(item.datetime * 1000).toLocaleString('tr-TR');
        const summary = item.summary ? item.summary.substring(0, 150) + '...' : 'Haberin devamı için tıklayın.';
        return `
            <div class="glass-card" style="padding:1.5rem;display:flex;flex-direction:column;">
                <div style="${imgParams}"></div>
                <span class="text-secondary text-sm" style="display:block;margin-bottom:0.5rem;">${item.source} • ${d}</span>
                <h3 style="margin-bottom:0.75rem;font-size:1.1rem;line-height:1.4;">${item.headline}</h3>
                <p class="text-secondary" style="flex:1;margin-bottom:1.5rem;font-size:0.95rem;line-height:1.5;">${summary}</p>
                <a href="${item.url}" target="_blank" style="color:var(--accent-primary);font-weight:500;display:flex;align-items:center;gap:0.5rem;text-decoration:none;">
                    Haberi Oku <i class="fa-solid fa-arrow-right"></i>
                </a>
            </div>`;
    }).join('');
}

// ===================== Favorites ===================== //
async function loadFavoritesData() {
    const favContainer = document.getElementById('favorites-cards');
    if (!favContainer) return;

    if (favoritesList.length === 0) {
        favContainer.innerHTML = '<p class="text-secondary" style="padding:1rem;">Henüz favori varlığınız yok. Tüm varlıklar sayfasından seçebilirsiniz.</p>';
        return;
    }

    favContainer.innerHTML = '<div class="glass-card skeleton-card">Favoriler yükleniyor...</div>';
    const quotes = await Promise.all(favoritesList.map(item => fetchQuote(item.symbol)));

    let html = '';
    favoritesList.forEach((item, i) => {
        const q = quotes[i];
        if (q && q.c) html += createCardHTML(item.name, item.symbol, q.c, q.dp, item.symbol);
    });

    favContainer.innerHTML = html;
    attachCardEvents(favContainer);

    const val = document.getElementById('global-search').value.trim().toUpperCase();
    if (val) document.getElementById('global-search').dispatchEvent(new Event('input'));
}

// ===================== Utils ===================== //
function updateDate() {
    const opts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    currentDateSpan.textContent = new Date().toLocaleDateString('tr-TR', opts);
}

function createToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast     = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons     = { success: 'fa-check-circle', error: 'fa-exclamation-circle', warning: 'fa-triangle-exclamation', info: 'fa-info-circle' };
    toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i> <span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'slideOut 0.3s ease-in forwards';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Boot
document.addEventListener('DOMContentLoaded', initApp);

// ===================== LIVE POLLING & ALARM SİSTEMİ ===================== //

let livePollingInterval   = null;
let lastSuccessfulQuoteMap = {};

// Sağ üst köşede CANLI / Bağlantı bekleniyor göstergesi
function setConnectionStatus(status) {
    let indicator = document.getElementById('live-indicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.id = 'live-indicator';
        indicator.style.cssText = `
            position:fixed;top:16px;right:16px;z-index:9998;
            display:flex;align-items:center;gap:8px;
            padding:6px 14px;border-radius:20px;font-size:0.8rem;font-weight:600;
            backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.1);
            transition:all 0.4s ease;`;
        document.body.appendChild(indicator);
    }
    if (status === 'live') {
        indicator.style.background   = 'rgba(16,185,129,0.15)';
        indicator.style.color        = '#10b981';
        indicator.style.borderColor  = 'rgba(16,185,129,0.3)';
        indicator.innerHTML = `<span style="width:8px;height:8px;border-radius:50%;background:#10b981;display:inline-block;animation:pulse-dot 1.5s infinite;"></span> CANLI`;
    } else {
        indicator.style.background   = 'rgba(245,158,11,0.15)';
        indicator.style.color        = '#f59e0b';
        indicator.style.borderColor  = 'rgba(245,158,11,0.3)';
        indicator.innerHTML = `<span style="width:8px;height:8px;border-radius:50%;background:#f59e0b;display:inline-block;"></span> Bağlantı bekleniyor...`;
    }
    if (!document.getElementById('pulse-style')) {
        const s = document.createElement('style');
        s.id = 'pulse-style';
        s.textContent = `@keyframes pulse-dot{0%,100%{opacity:1;transform:scale(1);}50%{opacity:0.5;transform:scale(1.3);}}`;
        document.head.appendChild(s);
    }
}

// Ekrandaki tüm kartların fiyat ve yüzde değerlerini güncelle
function updateCardsFromQuoteMap(quoteMap) {
    document.querySelectorAll('.portfolio-card').forEach(card => {
        const sym = card.getAttribute('data-symbol');
        const q   = quoteMap[sym];
        if (!q || !q.c) return;

        const formattedPrice = '₺' + parseFloat(q.c).toFixed(2);
        const priceEl = card.querySelector('.price-display');
        if (priceEl && priceEl.innerText !== formattedPrice) {
            priceEl.innerText        = formattedPrice;
            priceEl.style.transition = 'color 0.3s';
            priceEl.style.color      = q.dp >= 0 ? '#10b981' : '#ef4444';
            setTimeout(() => { priceEl.style.color = ''; }, 600);
        }

        const isUp    = q.dp >= 0;
        const badgeEl = card.querySelector('.price-change-badge');
        if (badgeEl) {
            badgeEl.style.color       = isUp ? 'var(--trend-up)'    : 'var(--trend-down)';
            badgeEl.style.background  = isUp ? 'var(--trend-up-bg)' : 'var(--trend-down-bg)';
            badgeEl.innerHTML = `<i class="fa-solid ${isUp ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}"></i> <span class="dp-val">${Math.abs(q.dp).toFixed(2)}</span>%`;
        }

        const alarmBtn = card.querySelector('.alarm-btn');
        if (alarmBtn) alarmBtn.setAttribute('data-price', q.c);
    });
}

// Fiyat alarmlarını kontrol et
function checkAlarms(quoteMap) {
    favoritesList.forEach(fav => {
        if (fav.targetPct === null || fav.targetPct === undefined || !fav.basePrice) return;
        const q = quoteMap[fav.symbol];
        if (!q || !q.c) return;

        const absChange = ((q.c - fav.basePrice) / fav.basePrice) * 100;
        let triggered   = false;
        let msg         = '';

        if (fav.targetPct > 0 && absChange >= fav.targetPct) {
            triggered = true;
            msg = `YÜKSELİŞ ALARMI: ${fav.symbol} hedeflediğiniz +%${fav.targetPct} büyümeyi geçerek ${q.c.toFixed(2)} TL oldu!`;
        } else if (fav.targetPct < 0 && absChange <= fav.targetPct) {
            triggered = true;
            msg = `DÜŞÜŞ ALARMI: ${fav.symbol} hedeflediğiniz %${fav.targetPct} düşüşe ulaştı. Güncel: ${q.c.toFixed(2)} TL`;
        }

        if (triggered) {
            createToast(msg, fav.targetPct > 0 ? 'success' : 'warning');
            if ('Notification' in window && Notification.permission === 'granted') {
                new Notification('Borsa Alarmı Tetiklendi', { body: msg });
            }
            fav.targetPct = null;
            addFavorite(fav).catch(err => console.error('Alarm güncellenirken hata:', err));
            const btn = document.querySelector(`.alarm-btn[data-symbol="${fav.symbol}"]`);
            if (btn) btn.style.color = '#f59e0b';
        }
    });
}

// Ana güncelleme döngüsü — her 60 saniyede bir çalışır
async function runPriceUpdateCycle() {
    const allCards       = document.querySelectorAll('.portfolio-card');
    const cardSymbols    = Array.from(allCards).map(c => c.getAttribute('data-symbol'));
    const favSymbols     = favoritesList.map(f => f.symbol);
    const combinedSymbols = [...new Set([...cardSymbols, ...favSymbols])];

    if (combinedSymbols.length === 0) return;

    try {
        // Cache'leri sıfırla → API'den taze veri gelsin
        if (typeof tvCache !== 'undefined')       { tvCache = null; tvCacheTime = 0; }
        if (typeof yfMetalsCache !== 'undefined') { yfMetalsCache = null; yfMetalsCacheTime = 0; }

        const quotes = await Promise.all(combinedSymbols.map(sym => fetchQuote(sym)));
        const quoteMap = {};
        combinedSymbols.forEach((sym, idx) => {
            if (quotes[idx] && quotes[idx].c > 0) quoteMap[sym] = quotes[idx];
        });

        Object.assign(lastSuccessfulQuoteMap, quoteMap);
        updateCardsFromQuoteMap(quoteMap);
        checkAlarms(quoteMap);
        setConnectionStatus('live');

    } catch (err) {
        console.warn('Fiyat güncelleme hatası, eski veriler korunuyor:', err);
        setConnectionStatus('waiting');
        createToast('Bağlantı bekleniyor... Fiyatlar bir önceki değerde gösteriliyor.', 'warning');
        if (Object.keys(lastSuccessfulQuoteMap).length > 0) {
            updateCardsFromQuoteMap(lastSuccessfulQuoteMap);
        }
    }
}

function startLivePricePolling() {
    if (livePollingInterval) clearInterval(livePollingInterval);

    if ('Notification' in window && Notification.permission !== 'granted' && Notification.permission !== 'denied') {
        Notification.requestPermission();
    }

    // Sayfa yüklendikten 3 saniye sonra ilk güncelleme
    setTimeout(runPriceUpdateCycle, 3000);

    // Sonra her 60 saniyede bir
    livePollingInterval = setInterval(runPriceUpdateCycle, 60000);
}
