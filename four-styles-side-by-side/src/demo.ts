import type { AddressInfo } from 'node:net'
import { createApp } from './app.js'
import {
  callGraphql,
  callGrpc,
  callJsonRpc,
  callRest,
  decode,
  graphql,
  operations,
  reserveMutation,
} from './clients.js'
import { createGrpcServer } from './grpc.js'
import { listen } from './listen.js'
import { recordHttp1, recordHttp2, type Exchange } from './recorder.js'
import { createStore } from './store.js'

const hex = (body: Buffer) => body.toString('hex').replace(/../g, '$& ').trim()

function show(exchange: Exchange) {
  const { method, path, status, requestBody, responseBody } = exchange
  const grpc = exchange.requestType.startsWith('application/grpc')
  const body = (side: 'request' | 'response', data: Buffer) => {
    if (data.length === 0) return
    if (!grpc) return console.log(`  ${data.toString()}`)
    console.log(`  ${hex(data)}`)
    console.log(`  （復号）${decode(path, side, data)}`)
  }

  console.log(`> ${method} ${path} ${exchange.requestType}`.trimEnd())
  body('request', requestBody)
  console.log(`< ${status} ${exchange.responseType}`)
  if (exchange.location) console.log(`  location: ${exchange.location}`)
  body('response', responseBody)
  for (const [name, value] of Object.entries(exchange.trailers)) {
    console.log(`  ${name}: ${value}`)
  }
}

async function runHttp1(client: (url: string) => Promise<void>) {
  const server = await listen(createApp(createStore()))
  const recorder = await recordHttp1(server.url)
  try {
    await client(recorder.url)
    return recorder.log
  } finally {
    await recorder.close()
    await server.close()
  }
}

async function runGrpc() {
  const server = createGrpcServer(createStore())
  await new Promise<void>((done) => server.listen(0, done))
  const { port } = server.address() as AddressInfo
  const recorder = await recordHttp2(`http://localhost:${port}`)
  try {
    await callGrpc(recorder.url)
    return recorder.log
  } finally {
    await recorder.close()
    server.close()
  }
}

const results: [string, Exchange[]][] = [
  ['REST', await runHttp1(callRest)],
  ['GraphQL', await runHttp1(callGraphql)],
  ['JSON-RPC', await runHttp1(callJsonRpc)],
  ['gRPC', await runGrpc()],
]

for (const [index, [name, log]] of results.entries()) {
  console.log(`\n--- ${index + 1}. ${name}`)
  for (const [i, exchange] of log.entries()) {
    console.log(`[${operations[i]}]`)
    show(exchange)
  }
}

console.log('\n--- 5. 記録係に見えるメソッド、パス、HTTP ステータス')
for (const [name, log] of results) {
  for (const [i, { method, path, status }] of log.entries()) {
    console.log(`${name} | ${operations[i]} | ${method} ${path} | ${status}`)
  }
}

console.log('\n--- 6. GraphQL で、ない勉強会を予約する（エラーになる）')
const server = await listen(createApp(createStore()))
try {
  for (const accept of [
    'application/graphql-response+json',
    'application/json',
  ]) {
    const res = await graphql(
      server.url,
      reserveMutation,
      { e: 'evt_999', u: 'usr_1' },
      accept,
    )
    console.log(`> accept: ${accept}`)
    console.log(`< ${res.status} ${res.type}`)
    console.log(`  ${res.body}`)
  }
} finally {
  await server.close()
}
