import { useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'

import { auth } from '@/lib/firebase/client'

export const useCurrentUserName = () => {
  const [name, setName] = useState<string | null>(null)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setName(user?.displayName ?? user?.email?.split('@')[0] ?? 'User')
    })
    return () => unsubscribe()
  }, [])

  return name || 'User'
}
