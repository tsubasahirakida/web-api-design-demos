# graphql-null-and-errors

第15章「GraphQL の null とエラー」のデモです。`!` の位置と、失敗の返し方を切り替えて、応答を比べます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で試すときは、サーバを起動して、表示された URL を呼びます。

```bash
npm run dev
```

認証は省き、予約する人はサーバで固定しています。
