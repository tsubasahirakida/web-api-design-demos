# status-and-errors

第5章「ステータスとエラー」のデモです。エラーの形によって、クライアントの分岐がどう変わるかを確かめます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i -X POST http://localhost:PORT/events -H 'content-type: application/json' -d '{"title":""}'
```

`https://example.com/problems/...` は、例として書いた URI です。
