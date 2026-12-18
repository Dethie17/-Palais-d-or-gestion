-- Réduire la surface exposée aux appels anonymes (rôle anon).
-- À exécuter une fois dans Supabase : Dashboard > SQL Editor > New query > Run.
--
-- generate_qr_token() et check_anon_exposure() étaient exécutables par
-- n'importe quel visiteur via /rest/v1/rpc/... (la fonction PostgreSQL
-- accorde EXECUTE à PUBLIC par défaut). On retire ce droit public puis on
-- le rend aux seuls comptes connectés et au service_role.

revoke execute on function public.generate_qr_token() from public;
revoke execute on function public.check_anon_exposure() from public;
revoke execute on function public.generate_qr_token() from anon;
revoke execute on function public.check_anon_exposure() from anon;

grant execute on function public.generate_qr_token() to authenticated, service_role;
grant execute on function public.check_anon_exposure() to authenticated, service_role;
