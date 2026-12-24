// クライアントとサーバの間に置く記録係。通信を中継しながら書き留める
import { createServer, request } from 'node:http'
import http2 from 'node:http2'
import type { AddressInfo, Server } from 'node:net'

export type Exchange = {
  method: string
  path: string
  status: number
  requestType: string
  requestBody: Buffer
  responseType: string
  location?: string
  responseBody: Buffer
  trailers: Record<string, string>
}

function start(server: Server) {
  return new Promise<string>((resolve) => {
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo
      resolve(`http://localhost:${port}`)
    })
  })
}

const stop = (server: Server) =>
  new Promise<void>((done, fail) => {
    server.close((error) => (error ? fail(error) : done()))
  })

// HTTP/1.1 用（REST、GraphQL、JSON-RPC）
export async function recordHttp1(target: string) {
  const log: Exchange[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const requestBody = Buffer.concat(chunks)
      const upstream = request(
        new URL(req.url ?? '/', target),
        { method: req.method, headers: req.headers },
        (reply) => {
          const received: Buffer[] = []
          reply.on('data', (chunk: Buffer) => received.push(chunk))
          reply.on('end', () => {
            const responseBody = Buffer.concat(received)
            log.push({
              method: req.method ?? '',
              path: req.url ?? '',
              status: reply.statusCode ?? 0,
              requestType: req.headers['content-type'] ?? '',
              requestBody,
              responseType: reply.headers['content-type'] ?? '',
              location: reply.headers.location,
              responseBody,
              trailers: {},
            })
            res.writeHead(reply.statusCode ?? 502, reply.headers)
            res.end(responseBody)
          })
        },
      )
      upstream.end(requestBody)
    })
  })
  const url = await start(server)
  return {
    url,
    log,
    close: () => {
      server.closeAllConnections()
      return stop(server)
    },
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

const pick = (headers: http2.IncomingHttpHeaders) =>
  Object.fromEntries(
    Object.entries(headers)
      .filter(([name]) => name.startsWith('grpc-'))
      .map(([name, value]) => [name, String(value)]),
  )

// HTTP/2 用（gRPC）。結果はトレーラー（本文のあとのヘッダー）でも届く
export async function recordHttp2(target: string) {
  const log: Exchange[] = []
  const upstream = http2.connect(target)
  const sessions = new Set<http2.ServerHttp2Session>()
  const server = http2.createServer()
  server.on('session', (session) => sessions.add(session))

  server.on('stream', (incoming, headers) => {
    // @types/node の型が Http2Stream なので、サーバ側の型にする
    const stream = incoming as http2.ServerHttp2Stream
    const sent: Buffer[] = []
    const received: Buffer[] = []
    const forwarded = upstream.request(headers)
    const exchange: Exchange = {
      method: text(headers[':method']),
      path: text(headers[':path']),
      status: 0,
      requestType: text(headers['content-type']),
      requestBody: Buffer.alloc(0),
      responseType: '',
      responseBody: Buffer.alloc(0),
      trailers: {},
    }
    stream.on('data', (chunk: Buffer) => {
      sent.push(chunk)
      forwarded.write(chunk)
    })
    stream.on('end', () => {
      exchange.requestBody = Buffer.concat(sent)
      forwarded.end()
    })

    let trailers: http2.IncomingHttpHeaders | undefined
    forwarded.on('response', (reply, flags) => {
      exchange.status = Number(reply[':status'])
      exchange.responseType = text(reply['content-type'])
      // すぐ失敗した呼び出しは、最初のヘッダーに結果が入って終わる
      if (flags & http2.constants.NGHTTP2_FLAG_END_STREAM) {
        exchange.trailers = pick(reply)
        log.push(exchange)
        stream.respond(reply, { endStream: true })
        return
      }
      stream.respond(reply, { waitForTrailers: true })
      stream.on('wantTrailers', () => stream.sendTrailers(trailers ?? {}))
      forwarded.on('data', (chunk: Buffer) => {
        received.push(chunk)
        stream.write(chunk)
      })
      forwarded.on('trailers', (value) => {
        trailers = value
      })
      forwarded.on('end', () => {
        exchange.responseBody = Buffer.concat(received)
        exchange.trailers = pick(trailers ?? {})
        log.push(exchange)
        stream.end()
      })
    })
  })

  const url = await start(server)
  return {
    url,
    log,
    close: async () => {
      upstream.close()
      for (const session of sessions) session.destroy()
      await stop(server)
    },
  }
}
