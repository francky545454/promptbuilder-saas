import { NextResponse } from 'next/server'

// Exécuté à chaque appel du cron (sinon Next.js le pré-calcule au build
// et Supabase n'est jamais réellement contacté).
export const dynamic = 'force-dynamic'

// Ping quotidien pour éviter la mise en pause du projet Supabase (plan gratuit).
// Essaie la clé service_role, puis la clé anon (déjà utilisée par le site) :
// n'importe quelle requête acceptée par l'API compte comme activité.
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const keys = [
    ['service_role', process.env.SUPABASE_SERVICE_ROLE_KEY],
    ['anon', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY],
  ] as const
  if (!url) return NextResponse.json({ ok: false, error: 'NEXT_PUBLIC_SUPABASE_URL absente' }, { status: 500 })

  const essais: string[] = []
  for (const [nom, key] of keys) {
    if (!key) { essais.push(`${nom}: absente`); continue }
    try {
      const r = await fetch(`${url}/rest/v1/profiles?select=id&limit=1`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: 'no-store',
      })
      if (r.ok) return NextResponse.json({ ok: true, key: nom, timestamp: new Date().toISOString() })
      essais.push(`${nom}: HTTP ${r.status}`)
    } catch (e) {
      essais.push(`${nom}: ${(e as Error).message}`)
    }
  }
  console.error('[keepalive]', essais.join(' | '))
  return NextResponse.json({ ok: false, essais }, { status: 500 })
}
