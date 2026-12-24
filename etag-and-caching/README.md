# etag-and-caching

第9章「ETag とキャッシュ」のデモです。304 と 412、共有キャッシュの `Vary` と `private` を確かめます。`src/shared-cache.ts` は、学ぶための小さな共有キャッシュで、実際の CDN やプロキシの代わりです。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i http://localhost:PORT/events/evt_1/settings
curl -i http://localhost:PORT/events/evt_1/settings -H 'if-none-match: "v1"'
curl -i -X PATCH http://localhost:PORT/events/evt_1/settings \
  -H 'content-type: application/merge-patch+json' \
  -H 'if-match: "v1"' \
  -d '{"description":"持ち物：ノートPC、名刺"}'
```
