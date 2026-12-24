import { execFile } from 'node:child_process'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { stringify } from 'yaml'
import { createApp, type Variant } from './app.js'
import { checkResponse, closed } from './contract.js'
import { generate } from './generate.js'
import { listen } from './listen.js'
import { loadSpec, type Spec } from './spec.js'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const bin = (name: string) => `${root}node_modules/.bin/${name}`
// 一時ファイルは、このフォルダの中に作って、最後に消す
const tmp = `${root}.tmp/`

// 失敗した終了も、出力と終了コードを返す
async function command(name: string, args: string[]) {
  try {
    const { stdout } = await exec(bin(name), args, { cwd: root })
    return { code: 0, stdout }
  } catch (error) {
    const failed = error as { code: number; stdout: string }
    return { code: failed.code, stdout: failed.stdout }
  }
}

// 仕様から型を作り直し、同じクライアントのコードを型チェックする
async function typecheckClient(spec: Spec) {
  await generate(spec, `${tmp}generated`)
  await copyFile(`${root}src/client.ts`, `${tmp}client.ts`)
  await writeFile(
    `${tmp}tsconfig.json`,
    JSON.stringify({
      extends: '../tsconfig.json',
      compilerOptions: { rootDir: '.', noEmit: true },
      include: ['*.ts'],
    }),
  )
  const { code, stdout } = await command('tsc', ['-p', '.tmp/tsconfig.json'])
  console.log(`tsc の終了コード: ${code}`)
  if (stdout) console.log(stdout.trim())
}

async function contract(variant: Variant, spec: Spec) {
  const server = await listen(createApp(variant))
  try {
    const res = await fetch(`${server.url}/events/evt_1`)
    const operation = { path: '/events/{eventId}', method: 'get' }
    const errors = await checkResponse(spec, operation, res)
    return errors.length === 0 ? '合格' : errors.join('、')
  } finally {
    await server.close()
  }
}

// 仕様を1か所だけ変えた写しを作る
function changed(edit: (spec: Spec) => void) {
  const copy = structuredClone(loadSpec())
  edit(copy)
  return copy
}

const eventOf = (spec: Spec) => spec.components.schemas.Event
const statusOf = (spec: Spec) =>
  spec.components.schemas.Reservation.properties!.status
const removeCapacity = (spec: Spec) => {
  delete eventOf(spec).properties!.capacity
  eventOf(spec).required = ['id', 'title', 'reservedCount']
}

type Case = {
  label: string
  edit: (spec: Spec) => void
  // 公開中の仕様の代わりに、比べる元を作る場合
  base?: (spec: Spec) => void
}

const breakingCases: Case[] = [
  {
    label: '応答の reservedCount を消す',
    edit: (spec) => {
      delete eventOf(spec).properties!.reservedCount
      eventOf(spec).required = ['id', 'title', 'capacity']
    },
  },
  {
    label: '応答の reservedCount を、必須でなくする',
    edit: (spec) => {
      eventOf(spec).required = ['id', 'title', 'capacity']
    },
  },
  {
    label: '応答に任意の venue を足す',
    edit: (spec) => {
      eventOf(spec).properties!.venue = { type: 'string' }
    },
  },
  {
    label: '応答の status に waitlisted を足す（x-extensible-enum）',
    edit: (spec) => {
      statusOf(spec)['x-extensible-enum'] = [
        'reserved',
        'cancelled',
        'waitlisted',
      ]
    },
  },
  {
    label: '応答の status に waitlisted を足す（enum で書いていた場合）',
    base: (spec) => {
      statusOf(spec).enum = ['reserved', 'cancelled']
    },
    edit: (spec) => {
      statusOf(spec).enum = ['reserved', 'cancelled', 'waitlisted']
    },
  },
  {
    label: '要求に必須の attendeeName を足す',
    edit: (spec) => {
      const post = spec.paths['/events/{eventId}/reservations'].post
      const body = post.requestBody as {
        content: Record<string, { schema: Record<string, unknown> }>
      }
      const schema = body.content['application/json'].schema
      schema.properties = {
        ...(schema.properties as object),
        attendeeName: { type: 'string' },
      }
      schema.required = ['attendeeName']
    },
  },
]

await mkdir(tmp, { recursive: true })
try {
  console.log('\n--- 1. 仕様の capacity を消して、型を作り直す')
  await typecheckClient(changed(removeCapacity))

  console.log('\n--- 2. 仕様はそのまま、実装だけを変える')
  console.log('仕様から作った型でのクライアントの型チェック:')
  await typecheckClient(loadSpec())
  console.log('実際の応答を、仕様と照らす:')
  for (const variant of [
    'ok',
    'capacity-as-string',
    'no-reserved-count',
    'leaks-email',
  ] as const) {
    console.log(`  ${variant}: ${await contract(variant, loadSpec())}`)
  }
  const optional = changed((spec) => {
    eventOf(spec).required = ['id', 'title', 'capacity']
  })
  console.log(
    `  no-reserved-count（仕様で required にしていない場合）: ${await contract('no-reserved-count', optional)}`,
  )
  console.log(
    `  leaks-email（テストだけ、書いていない項目を禁止）: ${await contract('leaks-email', closed(loadSpec()))}`,
  )

  console.log('\n--- 3. 公開中の仕様と比べる（oasdiff breaking）')
  for (const { label, edit, base } of breakingCases) {
    if (base) await writeFile(`${tmp}base.yaml`, stringify(changed(base)))
    await writeFile(`${tmp}revision.yaml`, stringify(changed(edit)))
    const { code, stdout } = await command('oasdiff', [
      'breaking',
      base ? '.tmp/base.yaml' : 'released/openapi.yaml',
      '.tmp/revision.yaml',
      '--fail-on',
      'ERR',
      '--color',
      'never',
    ])
    console.log(`[${label}] 終了コード: ${code}`)
    if (stdout) console.log(stdout.trim())
  }
} finally {
  await rm(tmp, { recursive: true, force: true })
}
