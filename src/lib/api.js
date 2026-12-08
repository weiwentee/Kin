import { supabase } from './supabase'

// Calls Kin's AI functions in api/ (label reading, translation, summary).
// They only run on Vercel: on the live site, a preview link, or locally with `npx vercel dev`.
// With plain `npm run dev` there is no /api, so we say that clearly instead of a vague error.

export async function callApi(name, body, { token } = {}) {
  if (!token) {
    const { data } = await supabase.auth.getSession()
    token = data.session?.access_token
  }
  let res
  try {
    res = await fetch(`/api/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'No connection. Check the internet and try again.')
  }

  let data = null
  try {
    data = await res.json()
  } catch {
    // not JSON: handled below
  }

  if (!res.ok || !data) {
    if (res.status === 404 || !data) {
      throw new ApiError(404, 'AI is not running here. Use `npx vercel dev` or the live site.')
    }
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`)
  }
  return data
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Blob/File -> base64 text without the "data:...;base64," prefix
export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',').pop())
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
