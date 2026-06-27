import { cookies } from 'next/headers'

import { getFirebaseAdminAuth } from '@/lib/firebase/admin'
import { perfLog } from '@/lib/utils/perf-logging'
import { incrementAuthCallCount } from '@/lib/utils/perf-tracking'

export async function getCurrentUser() {
  const cookieStore = await cookies()
  const sessionCookie = cookieStore.get('__session')?.value

  if (!sessionCookie) {
    return null
  }

  try {
    const auth = getFirebaseAdminAuth()
    const decodedToken = await auth.verifySessionCookie(sessionCookie, true)

    return {
      id: decodedToken.uid,
      email: decodedToken.email,
      user_metadata: {
        full_name: decodedToken.name || decodedToken.email?.split('@')[0] || 'User',
        name: decodedToken.name || 'User',
        avatar_url: decodedToken.picture || null,
        picture: decodedToken.picture || null
      }
    }
  } catch (error) {
    console.warn('Firebase session cookie verification failed:', error)
    return null
  }
}

export async function getCurrentUserId() {
  const count = incrementAuthCallCount()
  perfLog(`getCurrentUserId called - count: ${count}`)

  // Skip authentication mode (for personal Docker deployments)
  if (process.env.ENABLE_AUTH === 'false') {
    // Guard: Prevent disabling auth in Morphic Cloud deployments
    if (process.env.MORPHIC_CLOUD_DEPLOYMENT === 'true') {
      throw new Error(
        'ENABLE_AUTH=false is not allowed in MORPHIC_CLOUD_DEPLOYMENT'
      )
    }

    // Always warn when authentication is disabled (except in tests)
    if (process.env.NODE_ENV !== 'test') {
      console.warn(
        '⚠️  Authentication disabled. Running in anonymous mode.\n' +
          '   All users share the same user ID. For personal use only.'
      )
    }

    return process.env.ANONYMOUS_USER_ID || 'anonymous-user'
  }

  const user = await getCurrentUser()
  return user?.id ?? null
}
