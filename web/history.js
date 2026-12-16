// Keep the synchronous localStorage snapshot for pagehide, update guards and
// older tabs. Only superseded revisions go to this bounded, optional store.
const storeName = 'revisions';
const capacity = 20;

function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mruby-playground-history', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { autoIncrement: true });
    let blocked = false;
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('履歴データベースを開けません。'));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

export function historyStore() {
  // Serialize saves, reads and erasure, including while the database opens.
  let pending = Promise.resolve();
  function transact(mode, operation) {
    const task = pending.then(async () => {
      const db = await connect();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const result = operation(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(result?.result);
          tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    });
    pending = task.catch(() => {});
    return task;
  }
  return {
    archive(previous, current) {
      const fingerprint = ({ active, ...rest }) => JSON.stringify(rest);
      const keep = new Set(current.map(fingerprint));
      const changes = previous.filter(item => !keep.has(fingerprint(item)));
      if (!changes.length) return Promise.resolve();
      return transact('readwrite', store => {
        for (const project of changes.slice(-capacity)) store.add({ time: Date.now(), project });
        const keys = store.getAllKeys();
        keys.onsuccess = () => {
          for (const key of keys.result.slice(0, -capacity)) store.delete(key);
        };
      });
    },
    list: () => transact('readonly', store => store.getAll()),
    clear: () => transact('readwrite', store => store.clear())
  };
}
