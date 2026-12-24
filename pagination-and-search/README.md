# pagination-and-search

第7章「一覧」のデモです。ページの途中で一覧が変わったときの、ページ番号（offset）とカーソルの違いを確かめます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i 'http://localhost:PORT/events?limit=3'
```

`https://example.com/problems/...` は、例として書いた URI です。
