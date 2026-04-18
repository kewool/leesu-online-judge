require 'factory_bot_rails'

FactoryGirl = FactoryBot unless defined?(FactoryGirl)

RSpec.configure do |config|
  config.include FactoryBot::Syntax::Methods
end
