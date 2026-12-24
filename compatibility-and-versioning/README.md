# compatibility-and-versioning

第12章「壊さずに変える」のデモです。変更を1つずつ入れたサーバに古いクライアントを当て、`/v1` を新しい形への変換で動かします。認証は省いています。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i http://localhost:PORT/v1/events/evt_1
curl -i http://localhost:PORT/v2/events/evt_1
```
