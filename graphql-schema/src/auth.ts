// 例の値のトークン。認証の作り方は第10章
const tokens = new Map([['Bearer example-token-usr_1', 'usr_1']])

export const viewerOf = (authorization: string | null | undefined) =>
  tokens.get(authorization ?? '')
