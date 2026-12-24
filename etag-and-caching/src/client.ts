import { z } from 'zod'

const settingsBody = z.object({
  title: z.string(),
  description: z.string(),
})

export const settingsPath = '/events/evt_1/settings'

export async function getSettings(url: string) {
  const res = await fetch(`${url}${settingsPath}`)
  return {
    etag: res.headers.get('etag') ?? '',
    ...settingsBody.parse(await res.json()),
  }
}

export const patchSettings = (
  url: string,
  changes: { description: string },
  ifMatch?: string,
) =>
  fetch(`${url}${settingsPath}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/merge-patch+json',
      ...(ifMatch ? { 'if-match': ifMatch } : {}),
    },
    body: JSON.stringify(changes),
  })
