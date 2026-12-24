// 待たずに時間を進められる時計。デモとテスト用
export function createClock(startMs = 0) {
  let time = startMs
  return {
    now: () => time,
    advance: (ms: number) => {
      time += ms
    },
  }
}
