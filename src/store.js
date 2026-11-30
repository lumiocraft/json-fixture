// An in-memory store built from one JSON file. Every collection is a top-level
// array in that file; anything else is kept as a singleton resource.

export function loadStore(data) {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("the fixture must be a JSON object whose keys are collections");
  }
  const collections = new Map();
  const singletons = new Map();
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) collections.set(key, value.map((row) => ({ ...row })));
    else singletons.set(key, value);
  }
  return {
    collections,
    singletons,
    original: JSON.parse(JSON.stringify(data)),
    nextId(collection) {
      const rows = collections.get(collection) || [];
      let highest = 0;
      for (const row of rows) {
        const id = Number(row.id);
        if (Number.isInteger(id) && id > highest) highest = id;
      }
      return highest + 1;
    },
  };
}

export function resetStore(store) {
  const fresh = loadStore(store.original);
  store.collections = fresh.collections;
  store.singletons = fresh.singletons;
  return store;
}
