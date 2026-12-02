import { stripe, PACK } from '@/lib/stripe'
import { createServiceClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'

export async function POST(req: Request) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature')!

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch (e) {
    return NextResponse.json({ error: 'Webhook signature invalide' }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session
    const userId = session.metadata?.user_id

    // On ne crédite que les paiements réellement encaissés.
    if (userId && session.payment_status === 'paid') {
      // Ajout atomique + enregistrement de la transaction (fonction SQL add_credits).
      // Un même paiement renvoyé par Stripe n'est crédité qu'une seule fois.
      const { error } = await createServiceClient().rpc('add_credits', {
        p_user_id: userId,
        p_credits: PACK.credits,
        p_payment_id: (session.payment_intent as string) || session.id,
        p_amount_eur: PACK.priceEur,
      })
      if (error) {
        console.error('Webhook Stripe — ajout des crédits impossible :', error.message)
        // 500 → Stripe renverra le webhook plus tard (sans risque de double crédit).
        return NextResponse.json({ error: 'Erreur enregistrement' }, { status: 500 })
      }
    }
  }

  return NextResponse.json({ received: true })
}
