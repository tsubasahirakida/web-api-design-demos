# response-shape

第6章「JSON の形」のデモです。大きな整数の桁落ち、状態の値の追加、日付だけの値、小数の金額を確かめます。Node.js 26 で確認しています。

```bash
npm ci
npm run demo
```

`curl` で応答を見るときは、サーバを起動して、表示された URL を呼びます。`WAITLIST=1` を付けると、予約の状態が `waitlisted` になります。

```bash
WAITLIST=1 npm run dev
```
