import { createClient } from '@/lib/supabase/server'
import { anthropic, getAnthropicErrorMessage } from '@/lib/anthropic'
import { consumeCredit, refundCredit, pickModel } from '@/lib/credits'
import { NextResponse } from 'next/server'

export async function POST(req: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 })

  const { system, message, model } = await req.json()
  if (!message?.trim()) return NextResponse.json({ error: 'Message vide' }, { status: 400 })

  // Le crédit est retiré AVANT l'appel à l'IA (opération atomique), puis rendu en cas d'échec.
  if (!(await consumeCredit(supabase)))
    return NextResponse.json({ error: 'Crédits insuffisants.' }, { status: 402 })

  try {
    const resp = await anthropic.messages.create({
      model: pickModel(model),
      max_tokens: 4096,
      system: system || undefined,
      messages: [{ role: 'user', content: message }]
    })

    const text = resp.content[0].type === 'text' ? resp.content[0].text : ''

    return NextResponse.json({
      response: text,
      usage: { input: resp.usage.input_tokens, output: resp.usage.output_tokens }
    })
  } catch (e: unknown) {
    await refundCredit(user.id)
    return NextResponse.json({ error: getAnthropicErrorMessage(e) }, { status: 500 })
  }
}
