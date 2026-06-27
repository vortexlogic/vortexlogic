import * as admin from 'firebase-admin'

let initializedApp: admin.app.App | null = null

export function getFirebaseAdmin() {
  if (initializedApp) return initializedApp
  if (admin.apps.length > 0) {
    initializedApp = admin.apps[0]
    return initializedApp
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "vortexlogic"
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
  let privateKey = process.env.FIREBASE_PRIVATE_KEY

  try {
    if (privateKey && clientEmail) {
      if (privateKey.includes('\\n')) {
        privateKey = privateKey.replace(/\\n/g, '\n')
      }

      initializedApp = admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey
        })
      })
    } else {
      // Fallback for local development or Vercel environment
      initializedApp = admin.initializeApp({
        projectId
      })
    }
  } catch (error) {
    console.warn('Firebase Admin failed to initialize:', error)
  }

  return initializedApp
}

export function getFirebaseAdminAuth() {
  const app = getFirebaseAdmin()
  if (!app) {
    throw new Error('Firebase Admin App not initialized. Set FIREBASE_PRIVATE_KEY and FIREBASE_CLIENT_EMAIL.')
  }
  return admin.auth(app)
}
