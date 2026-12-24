// graphql は、読み込み方が2通りになると別のモジュールと見なす。
// GraphQL Yoga も Vite に読ませて、graphql を1つにそろえる
export default {
  test: {
    server: { deps: { inline: [/graphql/, /@envelop/, /@whatwg-node/] } },
  },
}
