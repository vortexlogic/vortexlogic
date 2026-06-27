import { type NextRequest, NextResponse } from 'next/server'

export async function updateSession(request: NextRequest) {
  const supabaseResponse = NextResponse.next({
    request
  })

  // Skip middleware checks if authentication is disabled (anonymous mode)
  if (process.env.ENABLE_AUTH === 'false') {
    return supabaseResponse
  }

  const session = request.cookies.get('__session')?.value

  // Define public paths that don't require authentication
  const publicPaths = [
    '/', // Root path
    '/auth', // Auth-related pages
    '/share', // Share pages
    '/api', // API routes (e.g. auth callbacks, session routes, webhooks)
    '/search-engine', // Search engine page
    '/search', // Search results page
    '/studio' // Creative studio page
  ]

  const pathname = request.nextUrl.pathname

  // Redirect to login if the user is not authenticated and the path is not public
  if (!session && !publicPaths.some(path => pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
