-- Apply only after the authenticated server admin API is deployed.
drop policy if exists "Allow public read access" on public.app_settings;
create policy "Allow explicit public settings"
on public.app_settings
for select
to anon, authenticated
using (
    key = any (array[
        'admin_guides_json',
        'affiliate_link',
        'ai_bot_enabled',
        'apk_download_prompt_enabled',
        'app_id',
        'community_modal_enabled',
        'community_whatsapp_link',
        'competition_feature_enabled',
        'competition_public_summary',
        'default_theme_preset',
        'featured_theme_presets',
        'free_bots_enabled',
        'maintenance_mode',
        'oauth_scopes',
        'payment_agents_enabled',
        'public_domain',
        'public_site_url',
        'readonly_mode',
        'redirect_url',
        'risk_disclaimer',
        'signup_cta_text',
        'signup_new_tab',
        'support_contact',
        'theme_selector_enabled'
    ]::text[])
);

alter view if exists public.competition_public_leaderboard set (security_invoker = true);

alter function public.update_app_settings_updated_at() set search_path = public;
alter function public.update_bots_data_updated_at() set search_path = public;
alter function public.update_community_links_updated_at() set search_path = public;
alter function public.update_competitions_updated_at() set search_path = public;

-- RLS remains the row-level boundary, while table grants expose only the
-- explicitly public read models. All writes flow through service-role APIs.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on table public.app_settings to anon, authenticated;
grant select on table public.bot_categories to anon, authenticated;
grant select on table public.bots_data to anon, authenticated;
grant select on table public.community_links to anon, authenticated;
grant select on table public.competitions to anon, authenticated;
grant select on table public.competition_prizes to anon, authenticated;

do $$
declare
    function_record record;
begin
    for function_record in
        select p.oid::regprocedure as function_signature
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and (
              p.proname like 'admin_%'
              or p.proname in (
                  'build_competition_summary',
                  'check_admin_login_active',
                  'competition_recalculate_participant',
                  'competition_record_cash_event',
                  'competition_record_trade_event',
                  'delete_bot_cascade',
                  'fn_update_admin_password',
                  'fn_update_admin_username',
                  'is_admin_session_valid',
                  'is_password_match',
                  'register_competition_participant',
                  'require_admin_session'
              )
          )
    loop
        execute format('revoke all on function %s from public, anon, authenticated', function_record.function_signature);
        execute format('grant execute on function %s to service_role', function_record.function_signature);
    end loop;
end;
$$;
