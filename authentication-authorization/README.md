# authentication-authorization

第10章「認証と認可」のデモです。別の利用者のトークンで同じ操作を呼び、対象ごとと項目ごとの認可を確かめます。`checkOwner: false` と `allowList: false` は、比較のための悪い例です。

このデモのトークンは、利用者のトークン（OAuth などで発行し、期限を持つもの）の代わりの簡略版です。値は例で、期限もありません。`src/keys.ts` は、発行した値のハッシュだけを保存する例です。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を使います（`PORT` をポート番号に置き換えます）。

```bash
npm run dev
curl -i http://localhost:PORT/reservations/rsv_1 -H 'authorization: Bearer example_token_usr_1'
curl -i http://localhost:PORT/reservations/rsv_1 -H 'authorization: Bearer example_token_usr_2'
```
