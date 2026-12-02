import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/server'

// Modèles proposés dans le tableau de bord. Tout autre nom envoyé par le
// navigateur est remplacé par le modèle par défaut (évite qu'un utilisateur
// choisisse un modèle non prévu).
export const ALLOWED_MODELS = [
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-opus-4-7',
] as const

export const DEFAULT_MODEL = 'claude-sonnet-4-6'

export function pickModel(requested: unknown): string {
  return typeof requested === 'string' && (ALLOWED_MODELS as readonly string[]).includes(requested)
    ? requested
    : DEFAULT_MODEL
}

// Retire 1 crédit de façon atomique (fonction SQL consume_credit).
// Renvoie true si le crédit a bien été retiré, false si le solde est insuffisant.
export async function consumeCredit(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc('consume_credit')
  if (error) {
    console.error('consume_credit :', error.message)
    return false
  }
  return typeof data === 'number'
}

// Rend 1 crédit quand l'appel à l'IA a échoué (réservé au serveur).
export async function refundCredit(userId: string): Promise<void> {
  const { error } = await createServiceClient()
    .rpc('add_credits', { p_user_id: userId, p_credits: 1 })
  if (error) console.error('Remboursement du crédit impossible :', error.message)
}
