// ===================== BORSA TAKİP — DATABASE MODULE ===================== //
// Tarayıcı üzerinde çalışan IndexedDB Veri Tabanı Modülü

const DB_NAME = 'FintrackDB';
const DB_VERSION = 1;
let dbInstance = null;

/**
 * Veri tabanını ilklendirir.
 */
function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = (event) => {
            console.error('Veri tabanı hatası:', event.target.error);
            reject(event.target.error);
        };

        request.onsuccess = (event) => {
            dbInstance = event.target.result;
            console.log('Veri tabanı başarıyla yüklendi.');
            resolve(dbInstance);
        };

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            
            // Kullanıcı ayarları/oturum için object store
            if (!db.objectStoreNames.contains('settings')) {
                db.createObjectStore('settings');
            }
            
            // Favori varlıklar için object store (symbol key'dir)
            if (!db.objectStoreNames.contains('favorites')) {
                db.createObjectStore('favorites', { keyPath: 'symbol' });
            }
        };
    });
}

/**
 * settings deposundan bir anahtarın değerini çeker.
 */
function getSetting(key) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return resolve(null);
        const transaction = dbInstance.transaction(['settings'], 'readonly');
        const store = transaction.objectStore('settings');
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * settings deposuna değer yazar.
 */
function setSetting(key, value) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return reject('Veri tabanı hazır değil.');
        const transaction = dbInstance.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');
        const request = store.put(value, key);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * settings deposundan değer siler.
 */
function deleteSetting(key) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return reject('Veri tabanı hazır değil.');
        const transaction = dbInstance.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');
        const request = store.delete(key);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * Tüm favorileri çeker.
 */
function getFavorites() {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return resolve([]);
        const transaction = dbInstance.transaction(['favorites'], 'readonly');
        const store = transaction.objectStore('favorites');
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Favoriyi kaydeder veya günceller (alarm ile birlikte).
 */
function addFavorite(fav) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return reject('Veri tabanı hazır değil.');
        const transaction = dbInstance.transaction(['favorites'], 'readwrite');
        const store = transaction.objectStore('favorites');
        const request = store.put(fav);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * Favoriyi siler.
 */
function removeFavorite(symbol) {
    return new Promise((resolve, reject) => {
        if (!dbInstance) return reject('Veri tabanı hazır değil.');
        const transaction = dbInstance.transaction(['favorites'], 'readwrite');
        const store = transaction.objectStore('favorites');
        const request = store.delete(symbol);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}
