import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types.ts'

export function publicSupabaseConfig(url?: string, key?: string) {
  try {
    const endpoint = new URL(url ?? '')
    if (
      endpoint.username ||
      endpoint.password ||
      endpoint.pathname !== '/' ||
      endpoint.search ||
      endpoint.hash ||
      (endpoint.protocol !== 'https:' &&
        !(
          endpoint.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
        )) ||
      !key?.startsWith('sb_publishable_')
    )
      return null
    return { url: endpoint.origin, key }
  } catch {
    return null
  }
}

const config = publicSupabaseConfig(
  import.meta.env?.VITE_SUPABASE_URL,
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY,
)

export const supabaseProject = config?.url

export let supabase: SupabaseClient<Database> | null = null

export async function initializeAuth() {
  if (!config) return
  const { createClient } = await import('@supabase/supabase-js')
  supabase = createClient<Database>(config.url, config.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: false },
  })
}
