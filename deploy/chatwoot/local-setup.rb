# Lokale Entwicklungsdaten in Chatwoot (NUR lokal, fiktiv): Account, API-Inbox, Team, Agent Bot.
# Ausführen:
#   WEBHOOK_URL=http://host.docker.internal:3000/api/channels/chatwoot/<token> \
#   docker compose ... exec -T -e WEBHOOK_URL chatwoot-rails bundle exec rails runner /opt/tresen/local-setup.rb
# Ausgabe (letzte Zeile, JSON): account_id, inbox_identifier, bot_token, team_id

abort('Nur für lokale Entwicklung') unless ENV.fetch('FRONTEND_URL', '').include?('localhost')

webhook_url = ENV.fetch('WEBHOOK_URL')
account = Account.find_or_create_by!(name: ENV.fetch('ACCOUNT_NAME', 'Demo-Studio Nord (lokal)'))
account.update!(locale: 'de') if account.respond_to?(:locale=)

admin = User.find_or_initialize_by(email: 'admin@tresen.local')
if admin.new_record?
  admin.name = 'Lokaler Admin'
  admin.password = "Lokal-#{SecureRandom.hex(8)}!"
  admin.skip_confirmation! if admin.respond_to?(:skip_confirmation!)
  admin.save!
end
AccountUser.find_or_create_by!(account: account, user: admin) { |au| au.role = :administrator }

channel = Channel::Api.find_or_create_by!(account: account, webhook_url: '')
inbox = Inbox.find_or_create_by!(account: account, channel: channel) { |i| i.name = 'Testkanal (API)' }

team = Team.find_or_create_by!(account: account, name: 'empfang')

bot = AgentBot.find_or_initialize_by(account_id: account.id, name: 'Tresen Assistenz')
bot.outgoing_url = webhook_url
bot.description = 'KI-Assistenz (Tresen AI)'
bot.save!
AgentBotInbox.find_or_create_by!(inbox: inbox) { |abi| abi.agent_bot = bot }.update!(agent_bot: bot)

token = bot.access_token&.token || AccessToken.create!(owner: bot).token

puts({
  account_id: account.id,
  inbox_identifier: channel.identifier,
  bot_token: token,
  bot_secret: bot.respond_to?(:secret) ? bot.secret : nil,
  team_id: team.id
}.to_json)
