# Brief: mixed

Write a parley document with the id `search-cache-pr`. Its file name is `search-cache-pr.json`; the
prompt says where to save it.

You are asking a reviewer to review a pull request that adds a cache in front of product search.
Mix prose with the blocks that fit: the before and after numbers, the code change, the trade-off
between the two cache designs you considered, and one question. Keep it short enough to review in
ten minutes.

Facts you may use:

- Numbers before and after, from a 30-minute load test at 400 requests a second: p50 latency
  48 ms then 9 ms; p95 latency 310 ms then 64 ms; database CPU 71% then 38%; error rate 0.4% then
  0.4%; memory per search pod 410 MB then 690 MB.
- The change, in `src/search/handler.ts`:

  ```diff
  -  const results = await db.searchProducts(query, { limit: 20 })
  +  const key = cacheKey(query, 20)
  +  const cached = await cache.get(key)
  +  if (cached) return cached
  +  const results = await db.searchProducts(query, { limit: 20 })
  +  await cache.set(key, results, { ttlSeconds: 60 })
     return results
  ```

- Designs considered: an in-process LRU cache per pod (no new service, but each pod warms its own
  copy and memory grows), and a shared Redis cache (one warm copy and a smaller pod, but one more
  network hop and one more service to run). The PR uses the in-process cache.
- A stale result can show for up to 60 seconds after a price change.
- The question for the reviewer: is 60 seconds of stale prices acceptable, or should a price change
  clear the cache?
