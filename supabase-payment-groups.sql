-- Paiement combiné de plusieurs enfants : une seule transaction SycaPay,
-- plusieurs abonnements liés à la même référence.

CREATE TABLE IF NOT EXISTS public.oresto_payment_groups (
  payment_reference TEXT PRIMARY KEY,
  subscription_ids TEXT[] NOT NULL,
  child_ids TEXT[] NOT NULL DEFAULT '{}',
  parent_username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

﻿CREATE OR REPLACE FUNCTION public.oresto_settle_payment_group(
  p_reference TEXT,
  p_tag TEXT,
  p_provider_tx TEXT DEFAULT NULL,
  p_event_id TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_group public.oresto_payment_groups%ROWTYPE;
  v_payment public.oresto_payments%ROWTYPE;
  v_sub_id TEXT;
  v_has_group BOOLEAN := FALSE;
  v_clean_ids TEXT[];
BEGIN
  SELECT * INTO v_payment
  FROM public.oresto_payments
  WHERE reference = p_reference
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'unknown', 'reference', p_reference);
  END IF;

  SELECT * INTO v_group
  FROM public.oresto_payment_groups
  WHERE payment_reference = p_reference;
  v_has_group := FOUND;

  IF v_has_group THEN
    SELECT ARRAY_AGG(DISTINCT sid ORDER BY sid)
      INTO v_clean_ids
    FROM unnest(v_group.subscription_ids) AS u(sid)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.oresto_payments p
      WHERE p.subscription_id = sid
        AND p.reference IS DISTINCT FROM p_reference
    );

    IF COALESCE(cardinality(v_clean_ids), 0) < 2 THEN
      DELETE FROM public.oresto_payment_groups
      WHERE payment_reference = p_reference;
      v_has_group := FALSE;
    ELSIF v_clean_ids IS DISTINCT FROM v_group.subscription_ids THEN
      UPDATE public.oresto_payment_groups
         SET subscription_ids = v_clean_ids,
             child_ids = COALESCE((
               SELECT ARRAY_AGG(DISTINCT s.child_id ORDER BY s.child_id)
               FROM public.subscriptions s
               WHERE s.id = ANY(v_clean_ids)
                 AND s.child_id IS NOT NULL
             ), '{}'::TEXT[])
       WHERE payment_reference = p_reference;

      SELECT * INTO v_group
      FROM public.oresto_payment_groups
      WHERE payment_reference = p_reference;
      v_has_group := FOUND;
    END IF;
  END IF;

  IF NOT v_has_group THEN
    INSERT INTO public.oresto_payment_groups (
      payment_reference, subscription_ids, child_ids, parent_username
    )
    SELECT
      p_reference,
      ARRAY_AGG(s.id ORDER BY s.created_at, s.id),
      ARRAY_AGG(DISTINCT s.child_id ORDER BY s.child_id)
        FILTER (WHERE s.child_id IS NOT NULL),
      v_payment.client_username
    FROM public.subscriptions s
    WHERE s.client_username = v_payment.client_username
      AND s.status IN ('pending', 'cancelled', 'active')
      AND ABS(EXTRACT(EPOCH FROM (s.created_at - v_payment.created_at))) <= 300
      AND NOT EXISTS (
        SELECT 1
        FROM public.oresto_payments p
        WHERE p.subscription_id = s.id
          AND p.reference IS DISTINCT FROM p_reference
      )
    HAVING COUNT(DISTINCT s.child_id) > 1;

    SELECT * INTO v_group
    FROM public.oresto_payment_groups
    WHERE payment_reference = p_reference;
    v_has_group := FOUND;

    IF NOT v_has_group THEN
      RETURN jsonb_build_object('outcome', 'unknown');
    END IF;
  END IF;

  IF v_payment.status <> 'pending' THEN
    RETURN jsonb_build_object('outcome', 'already', 'reference', p_reference, 'status', v_payment.status);
  END IF;

  IF p_tag IS NULL OR p_tag = 'PENDING' THEN
    RETURN jsonb_build_object('outcome', 'pending', 'reference', p_reference, 'status', v_payment.status);
  END IF;

  UPDATE public.oresto_payments
  SET provider_tx = COALESCE(p_provider_tx, provider_tx), provider_status = p_tag
  WHERE reference = p_reference;

  IF p_tag <> 'SUCCESS' THEN
    UPDATE public.oresto_payments
    SET status = CASE WHEN p_tag = 'CANCELED' THEN 'cancelled' ELSE 'failed' END,
        settled_at = NOW()
    WHERE reference = p_reference AND status = 'pending';

    UPDATE public.subscriptions
    SET status = 'cancelled'
    WHERE id = ANY(v_group.subscription_ids) AND status = 'pending';

    RETURN jsonb_build_object('outcome', 'ignored', 'reference', p_reference, 'status', p_tag);
  END IF;

  FOREACH v_sub_id IN ARRAY v_group.subscription_ids LOOP
    UPDATE public.subscriptions s SET
      status = 'active',
      meals_remaining = GREATEST(
        s.meals_remaining,
        public.oresto_subscription_months(s.start_date, s.end_date) * f.meals_included
      )
    FROM public.formulas f
    WHERE s.id = v_sub_id AND s.formula_id = f.id;
  END LOOP;

  UPDATE public.oresto_payments
  SET status = 'paid', paid_at = NOW(), settled_at = NOW()
  WHERE reference = p_reference AND status = 'pending';

  RETURN jsonb_build_object(
    'outcome', 'settled',
    'reference', p_reference,
    'status', 'paid',
    'subscriptionIds', v_group.subscription_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.oresto_settle_payment_group(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.oresto_settle_payment_group(TEXT, TEXT, TEXT, TEXT) TO service_role;


ALTER TABLE public.oresto_payment_groups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS oresto_payment_groups_parent_insert ON public.oresto_payment_groups;
DROP POLICY IF EXISTS oresto_payment_groups_parent_select ON public.oresto_payment_groups;
DROP POLICY IF EXISTS oresto_payment_groups_parent_update ON public.oresto_payment_groups;

-- Un parent ne voit et ne modifie que ses propres groupes ; le staff voit tout.
CREATE POLICY oresto_payment_groups_parent_select ON public.oresto_payment_groups
  FOR SELECT TO authenticated
  USING (public.is_staff() OR parent_username = public.current_app_username());
CREATE POLICY oresto_payment_groups_parent_insert ON public.oresto_payment_groups
  FOR INSERT TO authenticated
  WITH CHECK (public.is_staff() OR parent_username = public.current_app_username());
CREATE POLICY oresto_payment_groups_parent_update ON public.oresto_payment_groups
  FOR UPDATE TO authenticated
  USING (public.is_staff() OR parent_username = public.current_app_username())
  WITH CHECK (public.is_staff() OR parent_username = public.current_app_username());
GRANT SELECT, INSERT, UPDATE ON public.oresto_payment_groups TO authenticated;

REVOKE ALL ON FUNCTION public.oresto_settle_payment_group(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.oresto_settle_payment_group(TEXT, TEXT, TEXT, TEXT) TO service_role;
