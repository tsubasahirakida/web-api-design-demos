import { GraphQLError } from 'graphql'
import { createSchema } from 'graphql-yoga'
import { z } from 'zod'
import {
  connection,
  decodeCursor,
  eventCursor,
  idCursor,
  pageSize,
} from './page.js'
import type { EventRow, ReservationRow, Service } from './service.js'

// viewerId は HTTP の入口が確かめた値。service は要求ごとに作る
export type Context = { viewerId: string; service: Service }

export const typeDefs = /* GraphQL */ `
  type Query {
    upcomingEvents(first: Int!, after: String): EventConnection!
    reservation(id: ID!): Reservation
    node(id: ID!): Node
    viewer: Viewer!
  }

  type Mutation {
    cancelReservation(input: CancelReservationInput!): CancelReservationResult
  }

  interface Node {
    id: ID!
  }

  type Event implements Node {
    id: ID!
    title: String!
    organizer: User!
    # 主催者だけが読める。権限がなければ null
    reservations(first: Int!, after: String): ReservationConnection
  }

  type User {
    id: ID!
    name: String!
  }

  type Viewer {
    reservations(first: Int!, after: String): ReservationConnection!
  }

  type Reservation implements Node {
    id: ID!
    status: String!
    event: Event!
    attendee: User!
  }

  input CancelReservationInput {
    reservationId: ID!
  }

  union CancelReservationResult = CancelReservationSuccess | AlreadyCancelled

  interface CancelReservationError {
    message: String!
  }

  type CancelReservationSuccess {
    reservation: Reservation!
  }

  type AlreadyCancelled implements CancelReservationError {
    message: String!
  }

  type EventConnection {
    edges: [EventEdge!]!
    pageInfo: PageInfo!
  }

  type EventEdge {
    cursor: String!
    node: Event!
  }

  type ReservationConnection {
    edges: [ReservationEdge!]!
    pageInfo: PageInfo!
  }

  type ReservationEdge {
    cursor: String!
    node: Reservation!
  }

  type PageInfo {
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
    startCursor: String
    endCursor: String
  }
`

const pageArgs = z.object({
  first: z.int(),
  after: z.string().nullish(),
})
const idArgs = z.object({ id: z.string() })
const cancelArgs = z.object({
  input: z.object({ reservationId: z.string() }),
})

const fail = (message: string, code: string) =>
  new GraphQLError(message, { extensions: { code } })

function reservationPage(
  args: unknown,
  read: (after: string, limit: number) => ReservationRow[],
) {
  const { first, after } = pageArgs.parse(args)
  const size = pageSize(first)
  const [last] = after == null ? [''] : decodeCursor(after, idCursor)
  return connection(read(last, size + 1), size, (r) => [r.id], after != null)
}

export const schema = createSchema<Context>({
  typeDefs,
  resolvers: {
    Query: {
      upcomingEvents: (_parent, args: unknown, { service }) => {
        const { first, after } = pageArgs.parse(args)
        const size = pageSize(first)
        const last: [string, string] =
          after == null ? ['', ''] : decodeCursor(after, eventCursor)
        return connection(
          service.eventsAfter(last, size + 1),
          size,
          (e) => [e.starts_at, e.id],
          after != null,
        )
      },
      reservation: (_parent, args: unknown, { service }) =>
        service.reservation(idArgs.parse(args).id) ?? null,
      // ID から何でも引ける近道。同じ業務の層を通すので、条件は変わらない
      node: (_parent, args: unknown, { service }) => {
        const { id } = idArgs.parse(args)
        if (id.startsWith('rsv_')) {
          const found = service.reservation(id)
          return found ? { ...found, __typename: 'Reservation' } : null
        }
        const found = service.findEvent(id)
        return found ? { ...found, __typename: 'Event' } : null
      },
      viewer: () => ({}),
    },
    Mutation: {
      cancelReservation: (_parent, args: unknown, { service }) => {
        const { reservationId } = cancelArgs.parse(args).input
        const result = service.cancel(reservationId)
        switch (result.kind) {
          case 'cancelled':
            return {
              __typename: 'CancelReservationSuccess',
              reservation: result.reservation,
            }
          case 'already-cancelled':
            return {
              __typename: 'AlreadyCancelled',
              message: 'すでに取り消されています',
            }
          case 'forbidden':
            throw fail('取り消せるのは本人だけです', 'FORBIDDEN')
          case 'not-found':
            throw fail('予約がありません', 'NOT_FOUND')
        }
      },
    },
    Event: {
      organizer: (parent: EventRow, _args, { service }) =>
        service.user(parent.organizer_id),
      reservations: (parent: EventRow, args: unknown, { service }) =>
        reservationPage(args, (after, limit) =>
          service.eventReservationsAfter(parent, after, limit),
        ),
    },
    Viewer: {
      reservations: (_parent, args: unknown, { service }) =>
        reservationPage(args, (after, limit) =>
          service.myReservationsAfter(after, limit),
        ),
    },
    Reservation: {
      event: (parent: ReservationRow, _args, { service }) =>
        service.event(parent.event_id),
      attendee: (parent: ReservationRow, _args, { service }) =>
        service.user(parent.user_id),
    },
  },
})
