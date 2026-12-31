// Keep the synchronous localStorage snapshot for pagehide, update guards and
// older tabs. Generated numeric keys are rolling revisions. String keys keep
// snapshots and spaced backups out of the existing 20-revision rotation.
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
  function keep(project, kind, name, count) {
    return transact('readwrite', store => {
      const keys = store.getAllKeys(IDBKeyRange.bound(kind + ':', kind + ':~'));
      keys.onsuccess = () => {
        const time = Date.now();
        if (kind === 'backup') {
          for (const key of keys.result) {
            const [, stamp, ...label] = key.split(':');
            if (label.join(':') === project.label && time - Number(stamp) < 300000) return;
          }
          for (const key of keys.result.slice(0, 1 - count)) store.delete(key);
        } else if (keys.result.length >= count) {
          store.transaction.abort();
          return;
        }
        store.add({ time, project, kind, name }, kind + ':' + time + ':' + project.label);
      };
    });
  }
  return {
    snapshot: (project, name) => keep(project, 'snapshot', name, 20),
    backup: project => keep(project, 'backup', '自動バックアップ', 10),
    remove: key => transact('readwrite', store => store.delete(key)),
    archive(previous, current) {
      const fingerprint = ({ active, ...rest }) => JSON.stringify(rest);
      const keep = new Set(current.map(fingerprint));
      const changes = previous.filter(item => !keep.has(fingerprint(item)));
      if (!changes.length) return Promise.resolve();
      return transact('readwrite', store => {
        for (const project of changes.slice(-capacity)) store.add({ time: Date.now(), project });
        const keys = store.getAllKeys(IDBKeyRange.upperBound(Infinity));
        keys.onsuccess = () => {
          for (const key of keys.result.slice(0, -capacity)) store.delete(key);
        };
      });
    },
    list: () => transact('readonly', store => {
      const keys = store.getAllKeys();
      const rows = store.getAll();
      const result = {};
      rows.onsuccess = () => {
        result.result = rows.result.map((row, i) => ({ ...row, key: keys.result[i] }));
      };
      return result;
    }),
    clear: () => transact('readwrite', store => store.clear())
  };
}
