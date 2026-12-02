-- ═════════════════════════════════════════════════════════════════════════════
-- PromptBuilder Pro — Sécurisation des crédits (2026-12-02)
-- À exécuter UNE fois dans Supabase : SQL Editor > New query > coller > Run.
-- Script ré-exécutable sans risque (create or replace / if not exists).
--
-- Corrige :
--   1. Un utilisateur pouvait augmenter ses propres crédits (règle
--      "profiles_update_own" trop large) → verrou par trigger.
--   2. Décompte en deux temps (lecture puis écriture) → décompte atomique.
--   3. Webhook Stripe rejoué = crédits ajoutés deux fois → ajout idempotent.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1. VERROU : les utilisateurs ne peuvent pas augmenter leurs crédits ────
-- Seuls le serveur (service_role) et l'administrateur de la base le peuvent.
-- Diminuer ses crédits reste autorisé (c'est ce que fait consume_credit).
create or replace function public.protect_profile_credits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.credits > old.credits then
      raise exception 'Modification des crédits interdite' using errcode = '42501';
    end if;
    if new.total_purchased is distinct from old.total_purchased then
      raise exception 'Modification du total acheté interdite' using errcode = '42501';
    end if;
    if new.id is distinct from old.id then
      raise exception 'Modification de l''identifiant interdite' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_credits on public.profiles;
create trigger protect_profile_credits
  before update on public.profiles
  for each row execute function public.protect_profile_credits();

-- ─── 2. DÉCOMPTE ATOMIQUE d'un crédit pour l'utilisateur connecté ──────────
-- Renvoie le solde restant, ou NULL si le solde était insuffisant.
-- SECURITY INVOKER : s'exécute avec les droits de l'utilisateur (RLS + verrou).
create or replace function public.consume_credit()
returns integer
language sql
security invoker
set search_path = ''
as $$
  update public.profiles
     set credits = credits - 1
   where id = auth.uid() and credits >= 1
  returning credits;
$$;

revoke execute on function public.consume_credit() from public, anon;
grant  execute on function public.consume_credit() to authenticated;

-- ─── 3. AJOUT DE CRÉDITS — réservé au serveur ──────────────────────────────
-- p_payment_id renseigné  = achat Stripe : enregistre la transaction et
--   ignore un paiement déjà traité (renvoi du webhook). Renvoie false dans ce cas.
-- p_payment_id NULL       = remboursement d'un crédit après une erreur de l'IA.
create or replace function public.add_credits(
  p_user_id     uuid,
  p_credits     integer,
  p_payment_id  text    default null,
  p_amount_eur  numeric default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_credits is null or p_credits <= 0 then
    raise exception 'Nombre de crédits invalide';
  end if;

  if p_payment_id is not null then
    insert into public.transactions (user_id, stripe_payment_id, amount_eur, credits_purchased, status)
    values (p_user_id, p_payment_id, p_amount_eur, p_credits, 'completed')
    on conflict (stripe_payment_id) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      return false;  -- paiement déjà crédité
    end if;

    update public.profiles
       set credits = credits + p_credits,
           total_purchased = total_purchased + p_credits
     where id = p_user_id;
  else
    update public.profiles
       set credits = credits + p_credits
     where id = p_user_id;
  end if;

  return true;
end;
$$;

revoke execute on function public.add_credits(uuid, integer, text, numeric) from public, anon, authenticated;
grant  execute on function public.add_credits(uuid, integer, text, numeric) to service_role;

-- ─── Vérification (facultatif) ─────────────────────────────────────────────
-- select tgname from pg_trigger where tgname = 'protect_profile_credits';
-- select proname from pg_proc where proname in ('consume_credit', 'add_credits');
