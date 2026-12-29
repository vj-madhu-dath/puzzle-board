/* Browser storage. Boards and images live in IndexedDB on this device only. */
(function () {
  'use strict';
  let dbPromise;

  function open() {
    dbPromise = dbPromise || new Promise((resolve, reject) => {
      const req = indexedDB.open('puzzle-board', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('boards', { keyPath: 'id' });
        req.result.createObjectStore('images', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  // Resolves only once the transaction has committed, so "Saved" means saved.
  async function run(stores, mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const req = work(tx);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  window.Store = {
    boards: () => run('boards', 'readonly', (t) => t.objectStore('boards').getAll()),
    board: (id) => run('boards', 'readonly', (t) => t.objectStore('boards').get(id)),
    saveBoard: (b) => run('boards', 'readwrite', (t) => t.objectStore('boards').put(b)),
    deleteBoard: (id) => run('boards', 'readwrite', (t) => t.objectStore('boards').delete(id)),
    image: (id) => run('images', 'readonly', (t) => t.objectStore('images').get(id)).then((r) => r && r.blob),
    saveImage: (id, blob) => run('images', 'readwrite', (t) => t.objectStore('images').put({ id, blob })),
    // A restore lands completely or not at all.
    restore: (boards, images) => run(['boards', 'images'], 'readwrite', (t) => {
      for (const i of images) t.objectStore('images').put(i);
      for (const b of boards) t.objectStore('boards').put(b);
    }),
    // Drops images no board uses any more. Runs at start-up, when nothing can be undone.
    async sweepImages() {
      const used = new Set((await this.boards()).flatMap((b) => b.cards.map((c) => c.imageId)));
      const keys = await run('images', 'readonly', (t) => t.objectStore('images').getAllKeys());
      const stale = keys.filter((k) => !used.has(k));
      if (stale.length) await run('images', 'readwrite', (t) => { stale.forEach((k) => t.objectStore('images').delete(k)); });
    },
  };
})();
