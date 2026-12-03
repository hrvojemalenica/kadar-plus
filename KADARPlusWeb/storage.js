const databaseName = "kadar-plus-trip-alpha";
const storeName = "app-state";
const recordKey = "kit";

// Reference photos live in their own store, keyed by session id, NOT inside the
// kit record. The kit is rewritten in full on every save — every choice tapped,
// every note added — so putting image blobs in it would make every interaction
// slower as the collection grew.
const thumbnailStoreName = "thumbnails";
const databaseVersion = 2;

// app.js awaits loadKit() at the top level of the module. If that promise never
// settles, the module never finishes evaluating, render() never runs, and the
// page shows the stylesheet's background and nothing else — with no error
// anywhere. Every path below therefore has to settle, including the ones the
// IndexedDB spec lets hang: an "upgradeneeded" blocked by another tab holding
// an older connection fires neither success nor error.
const openTimeoutMs = 5000;

function openDatabase() {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(
      () => finish(reject, new Error("IndexedDB did not respond in time.")),
      openTimeoutMs
    );

    let request;
    try {
      request = indexedDB.open(databaseName, databaseVersion);
    } catch (error) {
      // Safari in private browsing throws here rather than firing onerror.
      finish(reject, error);
      return;
    }

    request.onupgradeneeded = () => {
      const database = request.result;
      // Additive only. Version 1 databases already hold the user's kit and
      // field notes in app-state; upgrading must never touch them.
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName);
      }
      if (!database.objectStoreNames.contains(thumbnailStoreName)) {
        database.createObjectStore(thumbnailStoreName);
      }
    };
    request.onsuccess = () => finish(resolve, request.result);
    request.onerror = () => finish(reject, request.error || new Error("IndexedDB refused to open."));
    request.onblocked = () => finish(reject, new Error("Another KADAR+ tab is holding the database open."));
  });
}

export async function loadKit(fallback) {
  if (typeof indexedDB === "undefined") return fallback;

  let database;
  try {
    database = await openDatabase();
    const value = await new Promise((resolve, reject) => {
      const request = database.transaction(storeName, "readonly").objectStore(storeName).get(recordKey);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return value ?? fallback;
  } catch (error) {
    // Starting fresh is always better than not starting. A load failure must
    // never be the reason the app does not appear.
    console.warn("KADAR+ could not read saved data, starting from defaults:", error);
    return fallback;
  } finally {
    try { database?.close(); } catch { /* already closed */ }
  }
}

export async function saveKit(kit) {
  if (typeof indexedDB === "undefined") {
    throw new Error("This browser does not provide storage, so nothing can be saved.");
  }

  const database = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(kit, recordKey);
      // Resolve on the transaction, not the request: the write is only durable
      // once the transaction completes.
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("The save was aborted, most likely out of storage quota."));
    });
  } finally {
    try { database.close(); } catch { /* already closed */ }
  }
}

// --- reference photos ------------------------------------------------------
//
// Every one of these swallows its own failure. A thumbnail is a nice-to-have
// hung off a field note; the note itself must save whether or not the picture
// does, and running out of quota must never cost someone their notes.

export async function saveThumbnail(sessionId, blob) {
  if (typeof indexedDB === "undefined" || !blob) return false;
  let database;
  try {
    database = await openDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(thumbnailStoreName, "readwrite");
      transaction.objectStore(thumbnailStoreName).put(blob, sessionId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Out of storage."));
    });
    return true;
  } catch (error) {
    console.warn("KADAR+ could not save the reference photo:", error);
    return false;
  } finally {
    try { database?.close(); } catch { /* already closed */ }
  }
}

export async function loadThumbnail(sessionId) {
  if (typeof indexedDB === "undefined") return null;
  let database;
  try {
    database = await openDatabase();
    return await new Promise((resolve, reject) => {
      const request = database.transaction(thumbnailStoreName, "readonly").objectStore(thumbnailStoreName).get(sessionId);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.warn("KADAR+ could not read the reference photo:", error);
    return null;
  } finally {
    try { database?.close(); } catch { /* already closed */ }
  }
}

export async function deleteThumbnail(sessionId) {
  if (typeof indexedDB === "undefined") return;
  let database;
  try {
    database = await openDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(thumbnailStoreName, "readwrite");
      transaction.objectStore(thumbnailStoreName).delete(sessionId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (error) {
    console.warn("KADAR+ could not delete the reference photo:", error);
  } finally {
    try { database?.close(); } catch { /* already closed */ }
  }
}

// Used by Clear All Local Data, and to tidy up after an import replaces the
// whole kit — the incoming notes have different ids, so the old images would
// otherwise sit there orphaned forever.
export async function deleteAllThumbnails() {
  if (typeof indexedDB === "undefined") return;
  let database;
  try {
    database = await openDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(thumbnailStoreName, "readwrite");
      transaction.objectStore(thumbnailStoreName).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (error) {
    console.warn("KADAR+ could not clear the reference photos:", error);
  } finally {
    try { database?.close(); } catch { /* already closed */ }
  }
}

// Real numbers from the browser, so the Settings screen can show what is
// actually used rather than an estimate anybody has to trust.
export async function storageUsage() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate) return null;
    return { usedBytes: estimate.usage ?? 0, quotaBytes: estimate.quota ?? 0 };
  } catch {
    return null;
  }
}
