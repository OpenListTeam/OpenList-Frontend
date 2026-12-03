import test from "node:test"
import assert from "node:assert/strict"
import { ImageUrlCache } from "./image_url_cache.ts"

test("LRU evicts the least recently used entry past the cap", () => {
  const c = new ImageUrlCache({ maxEntries: 2 })
  c.set("a", "/ae/a")
  c.set("b", "/ae/b")
  assert.equal(c.get("a"), "/ae/a") // a becomes most recent
  c.set("c", "/ae/c")
  assert.equal(c.has("a"), true)
  assert.equal(c.has("b"), false)
  assert.equal(c.has("c"), true)
})

test("get refreshes recency without changing the URL", () => {
  const c = new ImageUrlCache({ maxEntries: 2 })
  c.set("x", "url-x")
  c.set("y", "url-y")
  c.get("x")
  c.set("z", "url-z")
  assert.equal(c.has("x"), true)
  assert.equal(c.has("y"), false)
})

test("clear empties the cache", () => {
  const c = new ImageUrlCache()
  c.set("k", "v")
  c.clear()
  assert.equal(c.size, 0)
})
