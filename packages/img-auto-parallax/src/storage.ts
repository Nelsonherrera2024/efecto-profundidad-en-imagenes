// Persistent caches across page loads: model files, and the depth maps estimated from them.
// Every failure here (quota, private mode, blocked storage) is swallowed: the caches
// only ever save work, and without them everything is simply computed again.

/**
 * Where downloaded models are kept across page loads:
 * - `cache-api`: the Cache API (stores the HTTP response; suits large binaries)
 * - `indexeddb`: IndexedDB
 * - `none`: only the browser's HTTP cache (default)
 */
export type ModelCache = 'cache-api' | 'indexeddb' | 'none'

/**
 * Where estimated depth maps are kept, so a later visit skips the model entirely:
 * - `session`: `sessionStorage`, until the tab closes (~5 MB, a dozen or so images)
 * - `indexeddb`: IndexedDB, until cleared
 * - `none`: recomputed on every page load (default)
 */
export type DepthMapCache = 'session' | 'indexeddb' | 'none'

export const MODEL_CACHES: readonly ModelCache[] = ['cache-api', 'indexeddb', 'none']
export const DEPTH_MAP_CACHES: readonly DepthMapCache[] = ['session', 'indexeddb', 'none']

/** A stored depth map: nearness quantised to 8 bits, row-major. */
export interface StoredDepthMap {
  width: number
  height: number
  data: Uint8Array
}

const NAME = 'img-auto-parallax'
/** Bump when the stored depth format or its meaning changes. */
const DEPTH_VERSION = 1
const SESSION_PREFIX = `${NAME}:depth:`
const MODELS = 'models'
const DEPTH_MAPS = 'depth-maps'

// ---- IndexedDB --------------------------------------------------------------

let database: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      for (const store of [MODELS, DEPTH_MAPS]) {
        if (!request.result.objectStoreNames.contains(store))
          request.result.createObjectStore(store)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB is blocked.'))
  })
  database.catch(() => {
    database = undefined
  })
  return database
}

async function idb<T>(store: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const request = run(db.transaction(store, mode).objectStore(store))
    request.onsuccess = () => resolve(request.result as T)
    request.onerror = () => reject(request.error)
  })
}

// ---- models -----------------------------------------------------------------

/** Header holding the source URL of a model stored in the Cache API. */
const MODEL_URL_HEADER = 'x-img-auto-parallax-url'

/**
 * Each model has one slot (its name), holding the bytes and the URL they came from.
 * A new version has a new URL (bundlers hash file names): it misses, downloads,
 * and overwrites the slot, so outdated copies never pile up.
 * The Cache API keys requests by URL, so a slot is a same-origin path no server sees.
 */
function slotUrl(slot: string): string {
  return new URL(`/__${NAME}/models/${encodeURIComponent(slot)}`, location.origin).href
}

interface StoredModel {
  url: string
  bytes: Uint8Array
}

/** The model stored in `slot`, if it is the copy of `url`. */
export async function readModel(cache: ModelCache, slot: string, url: string): Promise<Uint8Array | undefined> {
  try {
    if (cache === 'cache-api') {
      const response = await (await caches.open(NAME)).match(slotUrl(slot))
      return response?.headers.get(MODEL_URL_HEADER) === url
        ? new Uint8Array(await response.arrayBuffer())
        : undefined
    }
    if (cache === 'indexeddb') {
      const value = await idb<StoredModel | undefined>(MODELS, 'readonly', store => store.get(slot))
      return value?.url === url && value.bytes instanceof Uint8Array
        ? value.bytes
        : undefined
    }
  }
  catch {}
  return undefined
}

/** Keep the model from `url` in `slot` for later page loads, replacing any older copy. Never throws. */
export async function writeModel(cache: ModelCache, slot: string, url: string, bytes: Uint8Array): Promise<void> {
  if (cache === 'none')
    return
  // A copy taken now: ONNX Runtime may take over the original buffer while this is pending.
  const copy = bytes.slice()
  try {
    if (cache === 'cache-api') {
      await (await caches.open(NAME)).put(slotUrl(slot), new Response(copy, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(copy.byteLength),
          [MODEL_URL_HEADER]: url,
        },
      }))
    }
    else if (cache === 'indexeddb') {
      const value: StoredModel = { url, bytes: copy }
      await idb(MODELS, 'readwrite', store => store.put(value, slot))
    }
  }
  catch {}
}

// ---- depth maps -------------------------------------------------------------

/** 0..1 nearness to the stored 8-bit form. */
export function quantizeNearness(nearness: ArrayLike<number>, width: number, height: number): StoredDepthMap {
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++)
    data[i] = Math.round(Math.min(1, Math.max(0, nearness[i] ?? 0)) * 255)
  return { width, height, data }
}

/** The stored 8-bit form back to 0..1 nearness. */
export function dequantizeNearness(map: StoredDepthMap): Float32Array {
  const out = new Float32Array(map.data.length)
  for (let i = 0; i < out.length; i++)
    out[i] = map.data[i]! / 255
  return out
}

function isStoredDepthMap(value: unknown): value is StoredDepthMap {
  const map = value as StoredDepthMap | undefined
  return !!map
    && Number.isInteger(map.width)
    && Number.isInteger(map.height)
    && map.width > 0
    && map.height > 0
    && map.data instanceof Uint8Array
    && map.data.length === map.width * map.height
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i)
  return bytes
}

function depthKey(key: string): string {
  return `v${DEPTH_VERSION} ${key}`
}

/** The depth map stored for `key` (model, resolution and image URL), if any. */
export async function readDepthMap(cache: DepthMapCache, key: string): Promise<StoredDepthMap | undefined> {
  try {
    if (cache === 'session') {
      const text = sessionStorage.getItem(SESSION_PREFIX + depthKey(key))
      if (!text)
        return undefined
      const { width, height, data } = JSON.parse(text) as { width: number, height: number, data: string }
      const map = {
        width,
        height,
        data: fromBase64(data),
      }
      return isStoredDepthMap(map)
        ? map
        : undefined
    }
    if (cache === 'indexeddb') {
      const value = await idb<unknown>(DEPTH_MAPS, 'readonly', store => store.get(depthKey(key)))
      return isStoredDepthMap(value)
        ? value
        : undefined
    }
  }
  catch {}
  return undefined
}

/** Keep a depth map for later page loads. Never throws. */
export async function writeDepthMap(cache: DepthMapCache, key: string, map: StoredDepthMap): Promise<void> {
  try {
    if (cache === 'session') {
      const name = SESSION_PREFIX + depthKey(key)
      const text = JSON.stringify({
        width: map.width,
        height: map.height,
        data: toBase64(map.data),
      })
      try {
        sessionStorage.setItem(name, text)
      }
      catch {
        // Full: make room by dropping our older maps, then try once more.
        clearSessionDepthMaps()
        sessionStorage.setItem(name, text)
      }
    }
    else if (cache === 'indexeddb') {
      await idb(DEPTH_MAPS, 'readwrite', store => store.put(map, depthKey(key)))
    }
  }
  catch {}
}

function clearSessionDepthMaps(): void {
  const keys: string[] = []
  for (let i = 0; i < sessionStorage.length; i++) {
    const name = sessionStorage.key(i)
    if (name?.startsWith(SESSION_PREFIX))
      keys.push(name)
  }
  for (const name of keys)
    sessionStorage.removeItem(name)
}

/**
 * Remove everything img-auto-parallax stored across page loads: cached models
 * (Cache API and IndexedDB) and depth maps (sessionStorage and IndexedDB).
 * Results already in memory on this page are kept.
 */
export async function clearCache(): Promise<void> {
  try {
    clearSessionDepthMaps()
  }
  catch {}
  try {
    if (typeof caches !== 'undefined')
      await caches.delete(NAME)
  }
  catch {}
  try {
    if (typeof indexedDB !== 'undefined') {
      await Promise.all([MODELS, DEPTH_MAPS].map(store => idb(store, 'readwrite', s => s.clear())))
    }
  }
  catch {}
}
