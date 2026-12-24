# graphql-schema

第14章「GraphQL のスキーマ」のデモです。同じ画面を GraphQL と REST で読み比べ、非推奨の項目を呼んでいるクライアントを記録します。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` やブラウザで試すときは、サーバを起動して、表示された URL を開きます。

```bash
npm run dev
```

認証は例の値のトークン（`Bearer example-token-usr_1`）で省略しています。

`vitest.config.js` を外すと、手元ではテストが `INTERNAL_SERVER_ERROR` で失敗しました。graphql 17 は開発用と通常用のモジュールを分けて公開していて、テストから2つが読み込まれると、`GraphQLError` を別のものと見なすためです。
