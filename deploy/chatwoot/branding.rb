# Setzt Name, Logos und Links der Chatwoot-Instanz auf Tresen AI.
# Ändert ausschließlich Installationseinstellungen (InstallationConfig) – kein Eingriff in den Code,
# keine Enterprise-Funktionen. LICENSE-Hinweise von Chatwoot bleiben unberührt.
#
# Ausführen (einmalig nach dem ersten Start bzw. nach Updates):
#   docker compose exec chatwoot-rails bundle exec rails runner /opt/tresen/branding.rb

app_url = ENV.fetch('TRESEN_APP_URL', 'https://app.tresen.ai')
brand_base = '/tresen-brand'

settings = {
  'INSTALLATION_NAME' => 'Tresen AI',
  'BRAND_NAME' => 'Tresen AI',
  'BRAND_URL' => app_url,
  'WIDGET_BRAND_URL' => app_url,
  'TERMS_URL' => "#{app_url}/agb",
  'PRIVACY_URL' => "#{app_url}/datenschutzerklaerung",
  'LOGO' => "#{brand_base}/logo.svg",
  'LOGO_DARK' => "#{brand_base}/logo_dark.svg",
  'LOGO_THUMBNAIL' => "#{brand_base}/logo_thumbnail.svg",
  'DISPLAY_MANIFEST' => false,
  'ENABLE_ACCOUNT_SIGNUP' => false
}

settings.each do |name, value|
  config = InstallationConfig.find_or_initialize_by(name: name)
  config.value = value
  config.locked = false if config.respond_to?(:locked=) && config.new_record?
  config.save!
  puts "✔ #{name}"
end

GlobalConfig.clear_cache if defined?(GlobalConfig) && GlobalConfig.respond_to?(:clear_cache)
puts 'Branding gesetzt.'
