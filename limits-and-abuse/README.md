# limits-and-abuse

第11章「上限とレート制限」のデモです。固定の時間枠とトークンバケット、`429` と `Retry-After`、本文の上限を確かめます。時計を差し替えるので、待ち時間はありません。保存はメモリで、サーバが1台の場合の例です。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。続けて11回呼ぶと、`429` になります。

```bash
npm run dev
curl -i http://localhost:PORT/events/evt_1 -H 'authorization: Bearer example_key_a'
```
