const DB_NAME = 'chessscope-local';
const DB_VERSION = 1;
let dbPromise;

function openDatabase() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('analyses')) db.createObjectStore('analyses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'username' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function getAnalysis(id) {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const request = db.transaction('analyses', 'readonly').objectStore('analyses').get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

export async function saveAnalysis(record) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const request = db.transaction('analyses', 'readwrite').objectStore('analyses').put(record);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteAnalysis(id) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const request = db.transaction('analyses', 'readwrite').objectStore('analyses').delete(id);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

export async function saveProfile(profile) {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const request = db.transaction('profiles', 'readwrite').objectStore('profiles').put(profile);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

export async function getRecentAnalyses(limit = 20) {
  const db = await openDatabase();
  if (!db) return [];
  return new Promise((resolve, reject) => {
    const request = db.transaction('analyses', 'readonly').objectStore('analyses').getAll();
    request.onsuccess = () => {
      resolve((request.result || []).filter(item => item.analysis).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, limit));
    };
    request.onerror = () => reject(request.error);
  });
}

export async function clearLocalAnalyses() {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve, reject) => {
    const request = db.transaction(['analyses', 'profiles'], 'readwrite');
    request.objectStore('analyses').clear();
    request.objectStore('profiles').clear();
    request.oncomplete = resolve;
    request.onerror = () => reject(request.error);
  });
}
