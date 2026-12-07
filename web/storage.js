function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('The local save was interrupted.'));
  });
}

function cardOf(project, thumbnail = null) {
  const {id, title, width, height, collection, createdAt, updatedAt, revision, transparent, background} = project;
  return {id, title, width, height, collection, createdAt, updatedAt, revision, transparent, background, thumbnail};
}

export async function openLibrary() {
  const request = indexedDB.open('zukidraw-library', 1);
  request.onupgradeneeded = () => {
    const database = request.result;
    database.createObjectStore('projects', {keyPath: 'id'});
    database.createObjectStore('cards', {keyPath: 'id'});
    database.createObjectStore('settings');
  };
  const database = await requestValue(request);
  database.onversionchange = () => database.close();
  const stores = ['projects', 'cards'];

  return {
    cards() {
      return requestValue(database.transaction('cards').objectStore('cards').getAll());
    },
    project(id) {
      return requestValue(database.transaction('projects').objectStore('projects').get(id));
    },
    settings(key = 'library') {
      return requestValue(database.transaction('settings').objectStore('settings').get(key));
    },
    setSettings(value, key = 'library') {
      const transaction = database.transaction('settings', 'readwrite');
      transaction.objectStore('settings').put(value, key);
      return transactionDone(transaction);
    },
    save(project) {
      const transaction = database.transaction(stores, 'readwrite');
      const done = transactionDone(transaction);
      const cards = transaction.objectStore('cards');
      const saved = cards.get(project.id);
      saved.onsuccess = () => {
        cards.put(cardOf(project, saved.result?.thumbnail));
        transaction.objectStore('projects').put(project);
      };
      return done;
    },
    thumbnail(id, revision, thumbnail) {
      const transaction = database.transaction('cards', 'readwrite');
      const done = transactionDone(transaction);
      const cards = transaction.objectStore('cards');
      const saved = cards.get(id);
      saved.onsuccess = () => {
        if (saved.result?.revision === revision) cards.put({...saved.result, thumbnail});
      };
      return done;
    },
    move(id, collection) {
      const transaction = database.transaction(stores, 'readwrite');
      const done = transactionDone(transaction);
      for (const name of stores) {
        const store = transaction.objectStore(name);
        const saved = store.get(id);
        saved.onsuccess = () => {
          if (saved.result) store.put({...saved.result, collection});
        };
      }
      return done;
    },
    remove(id) {
      const transaction = database.transaction(stores, 'readwrite');
      for (const name of stores) transaction.objectStore(name).delete(id);
      return transactionDone(transaction);
    },
    removeCollection(id, settings) {
      const transaction = database.transaction([...stores, 'settings'], 'readwrite');
      const done = transactionDone(transaction);
      for (const name of stores) {
        const cursor = transaction.objectStore(name).openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          if (entry.value.collection === id) entry.update({...entry.value, collection: ''});
          entry.continue();
        };
      }
      transaction.objectStore('settings').put(settings, 'library');
      return done;
    }
  };
}
