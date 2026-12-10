-- ============================================================
-- O RESTO — Correctif ciblé pour les comptes parents
-- 779551610 (rien à faire) et 777855568 (décembre 2026)
-- ============================================================

-- 779551610 : l'état actuel (abonnement actif + paiement payé + settled_at)
-- ne nécessite aucune modification.

-- 777855568 : restauration et ré-alignement des abonnements/mois

-- Étape 1 : sauvegarde de l'état avant modification (tables de backup)
create table if not exists public._repair_parents_2026_12_backup (
  subscription_id text primary key,
  client_username text not null,
  old_start_date text not null,
  old_end_date text,
  old_meals_remaining integer,
  new_start_date text,
  new_end_date text,
  new_meals_remaining integer,
  repaired_at timestamptz not null default now()
);

-- S-EAEE47FB (abonnement enfant Abdoul, novembre) : restaurer la période
-- novembre uniquement (au lieu de Nov→Jan) et recaler meals_remaining à 20.
insert into public._repair_parents_2026_12_backup
select
  id,
  client_username,
  start_date::text as old_start_date,
  end_date::text as old_end_date,
  meals_remaining as old_meals_remaining,
  '2026-11-01T00:00:00+00:00' as new_start_date,
  '2026-12-01T00:00:00+00:00' as new_end_date,
  20 as new_meals_remaining
from public.subscriptions
where id = 'S-EAEE47FB'
on conflict (subscription_id) do nothing;

update public.subscriptions
set
  start_date = '2026-11-01T00:00:00+00:00',
  end_date   = '2026-12-01T00:00:00+00:00',
  meals_remaining = 20
where id = 'S-EAEE47FB'
  and start_date = '2026-11-01T00:00:00+00:00'
  and end_date = '2027-01-01T00:00:00+00:00'
  and meals_remaining = 40;

-- S-73AAB7DF et S-EF920BAD (abonnements janvier 2027) -> décembre 2026
insert into public._repair_parents_2026_12_backup
select
  id,
  client_username,
  start_date::text as old_start_date,
  end_date::text as old_end_date,
  meals_remaining as old_meals_remaining,
  '2026-12-01T00:00:00+00:00' as new_start_date,
  '2027-01-01T00:00:00+00:00' as new_end_date,
  meals_remaining as new_meals_remaining
from public.subscriptions
where id in ('S-73AAB7DF','S-EF920BAD')
  and client_username = '777855568'
  and start_date = '2027-01-01T00:00:00+00:00'
on conflict (subscription_id) do nothing;

update public.subscriptions
set
  start_date = '2026-12-01T00:00:00+00:00',
  end_date   = '2027-01-01T00:00:00+00:00'
where id in ('S-73AAB7DF','S-EF920BAD')
  and client_username = '777855568'
  and start_date = '2027-01-01T00:00:00+00:00'
  and end_date = '2027-02-01T00:00:00+00:00';

-- Étape 2 : recréer le groupe de paiement pour le paiement novembre 54 000
-- (PAY-MVZ0QGW7) qui lie les deux enfants. Sans ce groupe, l'interface
-- ne comptabilise le paiement que pour un seul enfant.
insert into public.oresto_payment_groups (
  payment_reference,
  subscription_ids,
  child_ids,
  parent_username,
  entite_id
)
select
  'PAY-MVZ0QGW7',
  array['S-629DDDF3','S-EAEE47FB'],
  array['C-64057024','C-C2A55CFC'],
  '777855568',
  coalesce(
    (select entite_id from public.oresto_payments where reference = 'PAY-MVZ0QGW7' limit 1),
    (select entite_id from public.subscriptions where id = 'S-EAEE47FB' limit 1),
    (select id from public.entites where slug = 'groupe-ism' limit 1)
  )
on conflict (payment_reference) do update
set
  subscription_ids = excluded.subscription_ids,
  child_ids      = excluded.child_ids
where public.oresto_payment_groups.subscription_ids is distinct from excluded.subscription_ids;

-- Terminé
commit;

-- Rappels :
-- - Le mois de décembre 2026 est désormais payé pour les deux enfants
--   (S-EF920BAD pour Mohamed, S-73AAB7DF pour Abdoul).
-- - Le mois de novembre 2026 est payé pour les deux enfants
--   (via le groupe PAY-MVZ0QGW7, relié à S-629DDDF3 et S-EAEE47FB).
-- - Le groupe PAY-MXEPD53E pour le paiement décembre 54 000 existe déjà
--   avec les deux abonnements ; rien à changer.