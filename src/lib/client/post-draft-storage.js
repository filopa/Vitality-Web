const DATABASE_NAME = "vitality-post-drafts";
const STORE_NAME = "video-files";
const DATABASE_VERSION = 1;

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(
      new Error("Persistent browser storage is unavailable."),
    );
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Could not open browser storage."));
  });
}

async function runStoreOperation(mode, action) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    let transaction;
    let result;

    try {
      transaction = database.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      if (request) {
        request.onsuccess = () => {
          result = request.result;
        };
      }
    } catch (error) {
      database.close();
      reject(error);
      return;
    }

    transaction.oncomplete = () => {
      database.close();
      resolve(result);
    };
    transaction.onabort = () => {
      database.close();
      reject(
        transaction.error ||
          new Error("Browser storage operation was aborted."),
      );
    };
    transaction.onerror = () => {
      if (transaction.error) {
        database.close();
        reject(transaction.error);
      }
    };
  });
}

export function savePostDraftFile(uid, file) {
  return runStoreOperation("readwrite", (store) => store.put(file, uid));
}

export function getPostDraftFile(uid) {
  return runStoreOperation("readonly", (store) => store.get(uid));
}

export function removePostDraftFile(uid) {
  return runStoreOperation("readwrite", (store) => store.delete(uid));
}
