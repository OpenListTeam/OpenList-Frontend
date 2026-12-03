/**
 * Small LRU cache for archive image URLs.
 *
 * `/ae` extracts a single image from an archive on every request. While browsing a photo archive the user often flips
 * back and forth between the same few images, so we keep a bounded set of already-built URLs and prefetch neighbours
 * during idle time. Nothing is downloaded until the browser actually paints an <img> pointing at a warmed URL.
 */
export interface ImageUrlCacheOptions {
  maxEntries?: number
}

const DEFAULT_MAX_ENTRIES = 40

export class ImageUrlCache<K = string> {
  private map = new Map<K, string>()
  private max: number

  constructor(o: ImageUrlCacheOptions = {}) {
    this.max = o.maxEntries ?? DEFAULT_MAX_ENTRIES
  }

  get(key: K): string | undefined {
    const url = this.map.get(key)
    if (url === undefined) return undefined
    this.map.delete(key)
    this.map.set(key, url)
    return url
  }

  has(key: K): boolean {
    return this.map.has(key)
  }

  set(key: K, url: string): void {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, url)
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      this.map.delete(oldest.value)
    }
  }

  clear(): void {
    this.map.clear()
  }

  get size(): number {
    return this.map.size
  }
}

/** Runs `fn` on the next idle callback (with a timeout fallback), so prefetch never competes with the visible image. */
export function runWhenIdle(fn: () => void, timeout = 400): () => void {
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof w.requestIdleCallback === "function") {
    const id = w.requestIdleCallback(fn, { timeout })
    return () => w.cancelIdleCallback?.(id)
  }
  const id = window.setTimeout(fn, 16)
  return () => window.clearTimeout(id)
}
