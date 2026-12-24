// スキーマと resolver。画面と操作の言葉で作る
import { GraphQLError } from 'graphql'
import { createSchema } from 'graphql-yoga'
import { z } from 'zod'
import { compare, page } from './page.js'
import type {
  EventRecord,
  ReservationRecord,
  Store,
  UserRecord,
} from './store.js'

export type Context = { viewerId: string | undefined }

// removeOrganizerName は、非推奨の項目を消したあとのスキーマ
export function typeDefs({ removeOrganizerName = false } = {}) {
  const organizerName = removeOrganizerName
    ? ''
    : 'organizerName: String! @deprecated(reason: "organizer { name } を使う")'
  return /* GraphQL */ `
    type Query {
      upcomingEvents(first: Int!, after: String): EventConnection!
      event(by: EventBy!): Event
      viewer: Viewer
    }

    # どれか1つだけを指定する（September 2025 版の @oneOf）
    input EventBy @oneOf {
      id: ID
      slug: String
    }

    type Mutation {
      cancelReservation(
        input: CancelReservationInput!
      ): CancelReservationPayload
    }

    input CancelReservationInput {
      reservationId: ID!
      reason: String
    }

    type CancelReservationPayload {
      reservation: Reservation!
    }

    type Event {
      id: ID!
      title: String!
      startsAt: String!
      capacity: Int!
      reservedCount: Int!
      description: String!
      organizer: User!
      ${organizerName}
      # ログインしている人の予約。なければ null
      myReservation: Reservation
    }

    type User {
      id: ID!
      name: String!
    }

    # ログインしている本人だけに返す型
    type Viewer {
      name: String!
      reservedEvents(first: Int!, after: String): ReservedEventConnection!
    }

    type Reservation {
      id: ID!
      event: Event!
      # 値は増えることがある
      status: ReservationStatus!
      canCancel: Boolean!
    }

    enum ReservationStatus {
      RESERVED
      CANCELLED
    }

    type EventConnection {
      edges: [EventEdge!]!
      pageInfo: PageInfo!
    }

    type EventEdge {
      cursor: String!
      node: Event!
    }

    type ReservedEventConnection {
      edges: [ReservedEventEdge!]!
      pageInfo: PageInfo!
    }

    # 予約した日時は、人と勉強会の「つながり」の情報なので、edge に置く
    type ReservedEventEdge {
      cursor: String!
      reservedAt: String!
      node: Event!
    }

    type PageInfo {
      hasNextPage: Boolean!
      hasPreviousPage: Boolean!
      startCursor: String
      endCursor: String
    }
  `
}

const pageArgs = z.object({
  first: z.int(),
  after: z.string().nullish(),
})
const byArgs = z.object({
  by: z.object({ id: z.string().nullish(), slug: z.string().nullish() }),
})
const cancelArgs = z.object({
  input: z.object({
    reservationId: z.string(),
    reason: z.string().nullish(),
  }),
})

function requireViewer(context: Context) {
  if (!context.viewerId) {
    throw new GraphQLError('ログインしてください', {
      extensions: { code: 'UNAUTHENTICATED' },
    })
  }
  return context.viewerId
}

export function createBookingSchema(
  store: Store,
  options: { removeOrganizerName?: boolean } = {},
) {
  const user = (id: string): UserRecord => {
    const found = store.findUser(id)
    if (!found) throw new Error(`user not found: ${id}`)
    return found
  }
  const event = (id: string): EventRecord => {
    const found = store.findEvent(id)
    if (!found) throw new Error(`event not found: ${id}`)
    return found
  }

  return createSchema<Context>({
    typeDefs: typeDefs(options),
    resolvers: {
      Query: {
        upcomingEvents: (_parent, args: unknown) =>
          page(
            store.listEvents(),
            pageArgs.parse(args),
            (e) => [e.startsAt, e.id],
            (e, cursor) => ({ cursor, node: e }),
          ),
        event: (_parent, args: unknown) => {
          const { by } = byArgs.parse(args)
          return (
            (by.id != null
              ? store.findEvent(by.id)
              : store.findEventBySlug(by.slug ?? '')) ?? null
          )
        },
        viewer: (_parent, _args, context) =>
          context.viewerId ? user(context.viewerId) : null,
      },
      Mutation: {
        cancelReservation: (_parent, args: unknown, context) => {
          const viewerId = requireViewer(context)
          const { input } = cancelArgs.parse(args)
          const reservation = store.cancel(input.reservationId, viewerId)
          if (!reservation) {
            throw new GraphQLError('取り消せる予約がありません', {
              extensions: { code: 'NOT_CANCELLABLE' },
            })
          }
          return { reservation }
        },
      },
      Event: {
        organizer: (parent: EventRecord) => user(parent.organizerId),
        ...(options.removeOrganizerName
          ? {}
          : {
              organizerName: (parent: EventRecord) =>
                user(parent.organizerId).name,
            }),
        myReservation: (parent: EventRecord, _args, context) =>
          context.viewerId
            ? (store
                .reservationsOf(context.viewerId)
                .find(
                  (r) => r.eventId === parent.id && r.status === 'RESERVED',
                ) ?? null)
            : null,
      },
      Viewer: {
        reservedEvents: (parent: UserRecord, args: unknown) =>
          page(
            store
              .reservationsOf(parent.id)
              .filter((r) => r.status === 'RESERVED')
              .sort((a, b) =>
                compare([a.reservedAt, a.id], [b.reservedAt, b.id]),
              ),
            pageArgs.parse(args),
            (r) => [r.reservedAt, r.id],
            (r, cursor) => ({
              cursor,
              reservedAt: r.reservedAt,
              node: event(r.eventId),
            }),
          ),
      },
      Reservation: {
        event: (parent: ReservationRecord) => event(parent.eventId),
        canCancel: (parent: ReservationRecord) => parent.status === 'RESERVED',
      },
    },
  })
}
