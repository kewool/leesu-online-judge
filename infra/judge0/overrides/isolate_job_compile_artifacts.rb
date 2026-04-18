require_dependency Rails.root.join("app/jobs/isolate_job").to_s
require "fileutils"
require "json"
require "net/http"
require "securerandom"
require "shellwords"
require "uri"

module Judge0CompileArtifactPatch
  INTERNAL_METADATA_FILE_NAME = ".oj-internal.json"
  COMPILED_ARTIFACT_GLOB = "*.tar.gz"

  private

  def initialize_workdir
    super
    @oj_internal_metadata = load_oj_internal_metadata
  end

  def perform(submission_id)
    sweep_stale_compiled_artifacts
    @submission = Submission.find(submission_id)

    time = []
    memory = []

    submission.update(status: Status.process)
    submission.number_of_runs.times do
      initialize_workdir

      if oj_cleanup_only?
        delete_compiled_artifact
        mark_compile_only_success
        cleanup
        return
      end

      if oj_compile_only?
        if compiled_artifact_present?
          mark_compile_only_success
          cleanup
          return
        end

        if compile == :failure
          cleanup
          return
        end

        persist_compiled_artifact
        mark_compile_only_success
        cleanup
        return
      end

      if oj_run_only?
        restore_compiled_artifact
      elsif compile == :failure
        cleanup
        return
      end

      run
      verify

      time << submission.time
      memory << submission.memory

      cleanup
      break if submission.status != Status.ac
    end

    submission.time = time.inject(&:+).to_f / time.size
    submission.memory = memory.inject(&:+).to_f / memory.size
    submission.save
  rescue Exception => e
    raise e.message unless submission

    submission.finished_at ||= DateTime.now
    submission.update(message: e.message, status: Status.boxerr)
    cleanup(raise_exception = false)
  ensure
    call_callback
  end

  def load_oj_internal_metadata
    metadata_path = File.join(boxdir, INTERNAL_METADATA_FILE_NAME)
    return {} unless File.file?(metadata_path)

    JSON.parse(File.read(metadata_path))
  rescue JSON::ParserError => e
    raise "Invalid internal judge metadata: #{e.message}"
  ensure
    File.delete(metadata_path) if metadata_path && File.file?(metadata_path)
  end

  def oj_execution_mode
    (@oj_internal_metadata || {})["mode"].to_s
  end

  def oj_compile_only?
    oj_execution_mode == "compile_only"
  end

  def oj_run_only?
    oj_execution_mode == "run_only"
  end

  def oj_cleanup_only?
    oj_execution_mode == "cleanup_only"
  end

  def compiled_artifact_key
    key = (@oj_internal_metadata || {})["artifact_key"].to_s.strip
    raise "Missing compiled artifact key." if key.empty?

    key
  end

  def compiled_artifact_store_dir
    ENV.fetch("OJ_ARTIFACTS_DIR", "/judge0-artifacts")
  end

  def compiled_artifact_path
    File.join(compiled_artifact_store_dir, "#{compiled_artifact_key}.tar.gz")
  end

  def compiled_artifact_archive_name
    "#{compiled_artifact_key}.tar.gz"
  end

  def compiled_artifact_temp_path
    File.join(tmpdir, compiled_artifact_archive_name)
  end

  def compiled_artifact_upload_url
    value = (@oj_internal_metadata || {})["artifact_upload_url"].to_s.strip
    value.empty? ? nil : value
  end

  def compiled_artifact_download_url
    value = (@oj_internal_metadata || {})["artifact_download_url"].to_s.strip
    value.empty? ? nil : value
  end

  def compiled_artifact_delete_url
    value = (@oj_internal_metadata || {})["artifact_delete_url"].to_s.strip
    value.empty? ? nil : value
  end

  def compiled_artifact_uses_remote_store?
    compiled_artifact_upload_url || compiled_artifact_download_url || compiled_artifact_delete_url
  end

  def compiled_artifact_present?
    return false if compiled_artifact_uses_remote_store?

    File.file?(compiled_artifact_path)
  end

  def persist_compiled_artifact
    remove_source_file_from_boxdir if should_exclude_source_from_artifact?

    temp_path =
      if compiled_artifact_uses_remote_store?
        prepare_compiled_artifact_temp_file(compiled_artifact_temp_path)
      else
        FileUtils.mkdir_p(compiled_artifact_store_dir)
        "#{compiled_artifact_path}.tmp-#{SecureRandom.hex(8)}"
      end

    create_compiled_artifact_archive(temp_path)

    if compiled_artifact_upload_url
      upload_compiled_artifact(temp_path)
    else
      FileUtils.mv(temp_path, compiled_artifact_path, force: true)
      FileUtils.touch(compiled_artifact_path)
    end
  ensure
    FileUtils.rm_f(temp_path) if defined?(temp_path) && temp_path
  end

  def restore_compiled_artifact
    archive_path =
      if compiled_artifact_download_url
        prepare_compiled_artifact_temp_file(compiled_artifact_temp_path)
      else
        raise "Compiled artifact #{compiled_artifact_key} does not exist." unless compiled_artifact_present?
        compiled_artifact_path
      end

    download_compiled_artifact(archive_path) if compiled_artifact_download_url
    extract_compiled_artifact_archive(archive_path)
    FileUtils.touch(compiled_artifact_path) unless compiled_artifact_uses_remote_store?
  ensure
    if compiled_artifact_download_url && defined?(archive_path) && archive_path
      FileUtils.rm_f(archive_path)
    end
  end

  def delete_compiled_artifact
    if compiled_artifact_delete_url
      http_delete(compiled_artifact_delete_url, allow_not_found: true)
    elsif !compiled_artifact_uses_remote_store?
      FileUtils.rm_f(compiled_artifact_path)
    end
  end

  def compiled_artifact_ttl_seconds
    ENV.fetch("OJ_ARTIFACT_TTL_SECONDS", "1800").to_i
  end

  def sweep_stale_compiled_artifacts
    ttl_seconds = compiled_artifact_ttl_seconds
    return if ttl_seconds <= 0
    return unless Dir.exist?(compiled_artifact_store_dir)

    cutoff_time = Time.now - ttl_seconds
    Dir.glob(File.join(compiled_artifact_store_dir, COMPILED_ARTIFACT_GLOB)).each do |path|
      next unless File.file?(path)
      next if File.mtime(path) >= cutoff_time

      FileUtils.rm_f(path)
    rescue Errno::ENOENT
      next
    end
  end

  def should_exclude_source_from_artifact?
    submission.language&.compile_cmd.present? && !submission.is_project
  end

  def remove_source_file_from_boxdir
    source_path = File.join(boxdir, submission.language.source_file.to_s)
    FileUtils.rm_f(source_path) if File.file?(source_path)
  end

  def create_compiled_artifact_archive(target_path)
    command = [
      "tar",
      "-czf",
      target_path,
      "-C",
      boxdir,
      ".",
    ].map { |part| Shellwords.escape(part) }.join(" ")

    raise "Failed to persist compiled artifact." unless system(command)
  end

  def prepare_compiled_artifact_temp_file(path)
    initialize_file(path)
    path
  end

  def extract_compiled_artifact_archive(archive_path)
    command = [
      "tar",
      "-xzf",
      archive_path,
      "-C",
      boxdir,
    ].map { |part| Shellwords.escape(part) }.join(" ")

    raise "Failed to restore compiled artifact." unless system(command)
  end

  def upload_compiled_artifact(path)
    url = compiled_artifact_upload_url
    raise "Missing compiled artifact upload URL." unless url

    File.open(path, "rb") do |file|
      http_request(
        :put,
        url,
        body_stream: file,
        content_length: file.size,
      )
    end
  end

  def download_compiled_artifact(path)
    url = compiled_artifact_download_url
    raise "Missing compiled artifact download URL." unless url

    File.open(path, "wb") do |file|
      http_request(:get, url) do |response|
        response.read_body do |chunk|
          file.write(chunk)
        end
      end
    end
  end

  def http_delete(url, allow_not_found: false)
    http_request(:delete, url, allow_not_found: allow_not_found)
  end

  def http_request(method, url, body_stream: nil, content_length: nil, allow_not_found: false)
    uri = URI.parse(url)
    request_class = case method
                    when :delete then Net::HTTP::Delete
                    when :get then Net::HTTP::Get
                    when :put then Net::HTTP::Put
                    else
                      raise "Unsupported HTTP method: #{method}"
                    end

    request = request_class.new(uri.request_uri)
    if body_stream
      request.body_stream = body_stream
      request.content_length = content_length
    end

    Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https") do |http|
      http.request(request) do |response|
        code = response.code.to_i
        if code.between?(200, 299) || (allow_not_found && code == 404)
          if block_given?
            yield response
            return nil
          end

          return response
        end

        error_body = +""
        response.read_body { |chunk| error_body << chunk }
        raise "HTTP #{method.to_s.upcase} failed (#{code}): #{error_body.presence || response.message}"
      end
    end
  rescue URI::InvalidURIError => e
    raise "Invalid compiled artifact URL: #{e.message}"
  end

  def mark_compile_only_success
    submission.finished_at ||= DateTime.now
    submission.time = nil
    submission.wall_time = nil
    submission.memory = nil
    submission.stdout = nil
    submission.stderr = nil
    submission.exit_code = 0
    submission.exit_signal = nil
    submission.message = nil
    submission.status = Status.ac
    submission.save
  end
end

Rails.application.config.to_prepare do
  IsolateJob.prepend(Judge0CompileArtifactPatch) unless IsolateJob.ancestors.include?(Judge0CompileArtifactPatch)
end
