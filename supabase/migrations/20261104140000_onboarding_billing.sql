-- Self-Service-Onboarding & Stripe
--   * inbound_events: Stripe-Ereignisse deduplizieren
--   * studios.onboarding_completed_at: Fortschritt des Einrichtungsassistenten

alter table public.inbound_events
  drop constraint inbound_events_provider_check,
  add constraint inbound_events_provider_check check (provider in ('whatsapp', 'membership', 'simulator', 'chatwoot', 'stripe'));

alter table public.studios add column onboarding_completed_at timestamptz;
grant update (onboarding_completed_at) on public.studios to authenticated;
