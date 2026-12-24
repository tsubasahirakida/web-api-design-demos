# methods-safe-idempotent

第4章「メソッド」のデモです。同じ要求を2回送ったときの違い、PUT と PATCH の違い、QUERY での検索を確かめます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i -X QUERY http://localhost:PORT/events -H 'content-type: application/json' -d '{"titleContains":"型"}'
```
