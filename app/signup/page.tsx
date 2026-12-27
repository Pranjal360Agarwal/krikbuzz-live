import type { Metadata } from 'next'
import { AuthForm } from '@/components/auth-form'

export const metadata: Metadata = {
  title: 'Create your fan account · Krikbuzz Live',
  description: 'Create a free fan account to predict overs and join the live match chat.',
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const params = await searchParams
  const next = typeof params.next === 'string' && params.next.startsWith('/') ? params.next : '/'
  return <AuthForm mode="signup" nextPath={next} />
}
