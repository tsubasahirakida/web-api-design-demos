// ! の位置と、失敗の返し方を切り替えられるスキーマ
import { GraphQLError } from 'graphql'
import { createSchema } from 'graphql-yoga'
import { z } from 'zod'
import {
  fetchOrganizerName,
  type EventRecord,
  type ReservationRecord,
  type Store,
} from './store.js'

export type Options = {
  organizer?: 'Organizer!' | 'Organizer'
  name?: 'String!' | 'String'
  listItem?: 'Event!' | 'Event'
  reserveResult?: 'ReserveResult!' | 'ReserveResult'
  // 'errors' は、業務の失敗を errors で返す
  failures?: 'types' | 'errors'
  fullCode?: string
  newTypes?: boolean
}

export function typeDefs({
  organizer = 'Organizer!',
  name = 'String!',
  listItem = 'Event!',
  reserveResult = 'ReserveResult',
  failures = 'types',
  newTypes = false,
}: Options = {}) {
  const added = newTypes
    ? /* GraphQL */ `
        type ReservationLimitExceeded implements ReserveError {
          message: String!
        }
        # 失敗ではない結果
        type Waitlisted {
          position: Int!
        }
        # 悪い例：ReserveError を実装していない失敗
        type EventClosed {
          message: String!
        }
      `
    : ''
  const members = newTypes
    ? '| ReservationLimitExceeded | Waitlisted | EventClosed'
    : ''
  const reserveReturn = failures === 'types' ? reserveResult : 'Reservation'

  return /* GraphQL */ `
    type Query {
      event(id: ID!): Event
      events: [${listItem}]!
    }

    type Mutation {
      reserveEvent(input: ReserveEventInput!): ${reserveReturn}
    }

    input ReserveEventInput {
      eventId: ID!
    }

    type Event {
      id: ID!
      title: String!
      capacity: Int!
      organizer: ${organizer}
    }

    type Organizer {
      id: ID!
      name: ${name}
    }

    type Reservation {
      id: ID!
      event: Event!
    }

    union ReserveResult = ReserveSuccess | EventFull | AlreadyReserved ${members}

    interface ReserveError {
      message: String!
    }

    type ReserveSuccess {
      reservation: Reservation!
    }

    type EventFull implements ReserveError {
      message: String!
    }

    type AlreadyReserved implements ReserveError {
      message: String!
      reservation: Reservation!
    }

    ${added}
  `
}

const eventArgs = z.object({ id: z.string() })
const reserveArgs = z.object({ input: z.object({ eventId: z.string() }) })

type Outcome =
  | { __typename: 'ReserveSuccess'; reservation: ReservationRecord }
  | { __typename: 'EventFull'; message: string }
  | {
      __typename: 'AlreadyReserved'
      message: string
      reservation: ReservationRecord
    }
  | { __typename: 'ReservationLimitExceeded'; message: string }
  | { __typename: 'Waitlisted'; position: number }
  | { __typename: 'EventClosed'; message: string }

export function createDemoSchema(store: Store, options: Options = {}) {
  // 認証は省き、予約する人は固定（第10章では認証の結果から決める）
  const viewerId = 'usr_2'

  const reserve = (eventId: string): Outcome => {
    if (options.newTypes) {
      if (eventId === 'evt_limit') {
        return {
          __typename: 'ReservationLimitExceeded',
          message: '同時に持てる予約は3件までです',
        }
      }
      if (eventId === 'evt_wait') {
        return { __typename: 'Waitlisted', position: 2 }
      }
      if (eventId === 'evt_closed') {
        return { __typename: 'EventClosed', message: '受付は終了しました' }
      }
    }
    const event = store.findEvent(eventId)
    // 書き換えの前にだけ返すと約束した code
    if (!event) {
      throw new GraphQLError('勉強会がありません', {
        extensions: { code: 'NOT_FOUND' },
      })
    }
    const existing = store.findReservation(eventId, viewerId)
    if (existing) {
      return {
        __typename: 'AlreadyReserved',
        message: 'すでに予約しています',
        reservation: existing,
      }
    }
    if (event.reservedCount >= event.capacity) {
      return { __typename: 'EventFull', message: '満席です' }
    }
    event.reservedCount += 1
    return {
      __typename: 'ReserveSuccess',
      reservation: store.add(eventId, viewerId),
    }
  }

  return createSchema({
    typeDefs: typeDefs(options),
    resolvers: {
      Query: {
        event: (_parent, args: unknown) =>
          store.findEvent(eventArgs.parse(args).id) ?? null,
        events: () => store.events.slice(0, 3),
      },
      Mutation: {
        reserveEvent: (_parent, args: unknown) => {
          const { eventId } = reserveArgs.parse(args).input
          const outcome = reserve(eventId)
          if (options.failures !== 'errors') return outcome
          if (outcome.__typename === 'ReserveSuccess') {
            return outcome.reservation
          }
          const code =
            outcome.__typename === 'EventFull'
              ? (options.fullCode ?? 'EVENT_FULL')
              : 'ALREADY_RESERVED'
          throw new GraphQLError('予約できません', { extensions: { code } })
        },
      },
      Event: {
        organizer: (parent: EventRecord) => ({ id: parent.organizerId }),
      },
      Organizer: {
        name: (parent: { id: string }) => fetchOrganizerName(parent.id),
      },
      Reservation: {
        event: (parent: ReservationRecord) => store.findEvent(parent.eventId),
      },
    },
  })
}
