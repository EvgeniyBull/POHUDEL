import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { deleteAccount } from './handler.ts'

const url = Deno.env.get('SUPABASE_URL')
const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
if (!url || !serviceRole) throw new Error('Account deletion is not configured.')

const client = createClient(url, serviceRole, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
})

Deno.serve((request) =>
  deleteAccount(request, {
    async verifyIdentity(token) {
      const { data: claims, error: claimsError } =
        await client.auth.getClaims(token)
      if (
        claimsError ||
        claims?.claims.role !== 'authenticated' ||
        claims.claims.is_anonymous !== false
      )
        return null
      const { data, error } = await client.auth.getUser(token)
      if (
        error ||
        !data.user ||
        data.user.is_anonymous ||
        claims.claims.sub !== data.user.id
      )
        return null
      return { id: data.user.id, authenticationMethods: claims.claims.amr }
    },
    async hardDelete(userId) {
      const { error } = await client.auth.admin.deleteUser(userId, false)
      if (error) throw error
    },
    now: () => Math.floor(Date.now() / 1000),
  }),
)
