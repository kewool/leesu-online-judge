require 'rails_helper'
require 'tmpdir'

RSpec.describe IsolateJob, type: :job do
  subject(:job) { described_class.new }

  let(:artifact_key) { 'artifact-key' }
  let(:language) do
    create(
      :language,
      name: 'C++ (GCC 9.2.0)',
      compile_cmd: '/usr/local/gcc-9.2.0/bin/g++ %s main.cpp',
      run_cmd: './a.out',
      source_file: 'main.cpp'
    )
  end
  let(:submission) do
    create(
      :valid_submission,
      language_id: language.id,
      source_code: <<~CPP,
        #include <iostream>
        int main() { std::cout << "OK\\n"; }
      CPP
      stdin: '',
      expected_output: "OK\n"
    )
  end

  before do
    allow(Submission).to receive(:find).with(submission.id).and_return(submission)
    allow(job).to receive(:sweep_stale_compiled_artifacts)
    allow(job).to receive(:call_callback)
    allow(job).to receive(:cleanup)
  end

  describe '#perform' do
    context 'when execution mode is compile_only and artifact already exists' do
      before do
        allow(job).to receive(:initialize_workdir) do
          job.instance_variable_set(
            :@oj_internal_metadata,
            { 'mode' => 'compile_only', 'artifact_key' => artifact_key }
          )
        end
        allow(job).to receive(:compiled_artifact_present?).and_return(true)
        allow(job).to receive(:compile)
        allow(job).to receive(:persist_compiled_artifact)
      end

      it 'skips compilation and marks the submission accepted' do
        job.perform(submission.id)

        expect(job).not_to have_received(:compile)
        expect(job).not_to have_received(:persist_compiled_artifact)
        expect(job).to have_received(:cleanup)

        submission.reload
        expect(submission.status).to eq(Status.ac)
        expect(submission.exit_code).to eq(0)
      end
    end

    context 'when execution mode is compile_only and a new artifact is needed' do
      before do
        allow(job).to receive(:initialize_workdir) do
          job.instance_variable_set(
            :@oj_internal_metadata,
            { 'mode' => 'compile_only', 'artifact_key' => artifact_key }
          )
        end
        allow(job).to receive(:compiled_artifact_present?).and_return(false)
        allow(job).to receive(:compile).and_return(:success)
        allow(job).to receive(:persist_compiled_artifact)
        allow(job).to receive(:run)
      end

      it 'compiles once, stores the artifact, and exits early' do
        job.perform(submission.id)

        expect(job).to have_received(:compile)
        expect(job).to have_received(:persist_compiled_artifact)
        expect(job).not_to have_received(:run)

        submission.reload
        expect(submission.status).to eq(Status.ac)
      end
    end

    context 'when execution mode is run_only' do
      before do
        allow(job).to receive(:initialize_workdir) do
          job.instance_variable_set(
            :@oj_internal_metadata,
            { 'mode' => 'run_only', 'artifact_key' => artifact_key }
          )
        end
        allow(job).to receive(:restore_compiled_artifact)
        allow(job).to receive(:run)
        allow(job).to receive(:verify) do
          submission.time = BigDecimal('0.002')
          submission.memory = 3256
          submission.status = Status.ac
        end
        allow(job).to receive(:compile)
      end

      it 'restores the artifact and records the execution result' do
        job.perform(submission.id)

        expect(job).to have_received(:restore_compiled_artifact)
        expect(job).to have_received(:run)
        expect(job).to have_received(:verify)
        expect(job).not_to have_received(:compile)

        submission.reload
        expect(submission.status).to eq(Status.ac)
        expect(submission.time.to_f).to eq(0.002)
        expect(submission.memory).to eq(3256)
      end
    end

    context 'when execution mode is cleanup_only' do
      before do
        allow(job).to receive(:initialize_workdir) do
          job.instance_variable_set(
            :@oj_internal_metadata,
            { 'mode' => 'cleanup_only', 'artifact_key' => artifact_key }
          )
        end
        allow(job).to receive(:delete_compiled_artifact)
        allow(job).to receive(:compile)
        allow(job).to receive(:run)
      end

      it 'removes the artifact and returns an accepted status' do
        job.perform(submission.id)

        expect(job).to have_received(:delete_compiled_artifact)
        expect(job).not_to have_received(:compile)
        expect(job).not_to have_received(:run)

        submission.reload
        expect(submission.status).to eq(Status.ac)
        expect(submission.exit_code).to eq(0)
      end
    end
  end

  describe '#load_oj_internal_metadata' do
    it 'parses BOM-prefixed metadata and deletes the temporary file' do
      Dir.mktmpdir do |dir|
        metadata_path = File.join(dir, IsolateJob::INTERNAL_METADATA_FILE_NAME)
        File.binwrite(metadata_path, "\uFEFF{\"mode\":\"compile_only\",\"artifact_key\":\"abc\"}")
        job.instance_variable_set(:@boxdir, dir)

        metadata = job.send(:load_oj_internal_metadata)

        expect(metadata).to eq(
          'mode' => 'compile_only',
          'artifact_key' => 'abc'
        )
        expect(File).not_to exist(metadata_path)
      end
    end
  end

  describe '#reported_memory_kb' do
    it 'prefers max-rss over cg-mem when both are present' do
      value = job.send(
        :reported_memory_kb,
        { :'max-rss' => '3256', :'cg-mem' => '32768' }
      )

      expect(value).to eq('3256')
    end

    it 'falls back to cg-mem when max-rss is missing' do
      value = job.send(:reported_memory_kb, { :'cg-mem' => '32768' })

      expect(value).to eq('32768')
    end
  end
end
