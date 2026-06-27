import { createClient } from '@supabase/supabase-js'

import { getSupabaseUrl } from './keys'

export function createAdminClient() {
  const url = getSupabaseUrl()
  const secretKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_DB_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_DB_SUPABASE_SECRET_KEY

  if (!url || !secretKey) {
    throw new Error(
      'Supabase admin client is not configured. Set SUPABASE_SECRET_KEY.'
    )
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  })
}
