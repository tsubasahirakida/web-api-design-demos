import { z } from 'zod'
import { createApp, event } from './app.js'
import { fetchStatus, oldLabel, tolerantLabel } from './client.js'
import { listen } from './listen.js'

async function run(
  waitlist: boolean,
  scenario: (url: string) => Promise<void>,
) {
  const server = await listen(createApp({ waitlist }))
  try {
    await scenario(server.url)
  } finally {
    await server.close()
  }
}

console.log('\n--- 1. 大きな整数の ID')
await run(false, async (url) => {
  const res = await fetch(`${url}/legacy/events/1`)
  const text = await res.text()
  console.log(`応答の本文: ${text}`)
  const { id } = z.object({ id: z.number() }).parse(JSON.parse(text))
  console.log(`JSON.parse した id: ${id}`)

  const good = await fetch(`${url}/events/1`)
  const body = z.object({ id: z.string() }).parse(await good.json())
  console.log(`文字列で返した id: ${body.id}`)
})

console.log('\n--- 2. 状態に waitlisted を足す')
for (const waitlist of [false, true]) {
  await run(waitlist, async (url) => {
    const status = await fetchStatus(url)
    console.log(`status: ${status}`)
    console.log(`  古いクライアント: ${oldLabel(status)}`)
    console.log(`  知らない値を分けるクライアント: ${tolerantLabel(status)}`)
  })
}

console.log('\n--- 3. 日付だけの値を Date にする')
const date = event.registrationDeadline
console.log(`締め切り日: ${date}`)
for (const timeZone of ['Asia/Tokyo', 'America/Los_Angeles']) {
  process.env.TZ = timeZone // 端末のタイムゾーンを切り替える
  console.log(
    `${timeZone}: new Date(...).getDate() = ${new Date(date).getDate()}`,
  )
}

console.log('\n--- 4. 小数の金額')
console.log(`0.1 + 0.2 = ${0.1 + 0.2}`)
console.log(`19.99 * 100 = ${19.99 * 100}`)
console.log(`Math.floor(19.99 * 100) = ${Math.floor(19.99 * 100)}`)
console.log(`最小単位の整数で持つ: 1999 * 3 = ${1999 * 3}`)
