require 'rails_helper'

RSpec.describe Submission, type: :model do
  it { should validate_presence_of(:source_code) }
  it { should validate_presence_of(:language_id) }

  describe "#language" do
    let(:language) { create(:language) }

    it "returns language" do
      submission = create(:submission, { language_id: language.id })
      expect(submission.language).to eq(language)
    end
  end

  it "is invalid because Language with given id doesn't exist" do
    submission = build(:submission, { language_id: Language.all.size + 1 })
    expect(submission).not_to be_valid
  end

  it "is valid because Language with given id exists" do
    language = create(:language)
    submission = build(:submission, { language_id: language.id })
    expect(submission).to be_valid
  end

  describe 'decoded attribute cache' do
    let(:submission) { build(:submission) }

    it 'refreshes stdout after multiple writes on the same instance' do
      submission.stdout = "first\n"
      expect(submission.stdout).to eq("first\n")

      submission.stdout = "second\n"
      expect(submission.stdout).to eq("second\n")
    end
  end
end
