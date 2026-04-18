require "fileutils"
require "json"
require "net/http"
require "securerandom"
require "shellwords"
require "uri"

class IsolateJob < ApplicationJob
  retry_on RuntimeError, wait: 0.1.seconds, attempts: 100

  queue_as ENV["JUDGE0_VERSION"].to_sym

  STDIN_FILE_NAME = "stdin.txt"
  STDOUT_FILE_NAME = "stdout.txt"
  STDERR_FILE_NAME = "stderr.txt"
  METADATA_FILE_NAME = "metadata.txt"
  ADDITIONAL_FILES_ARCHIVE_FILE_NAME = "additional_files.zip"
  INTERNAL_METADATA_FILE_NAME = ".oj-internal.json"
  COMPILED_ARTIFACT_GLOB = "*.tar.gz"

  attr_reader :submission, :cgroups,
              :box_id, :workdir, :boxdir, :tmpdir,
              :source_file, :stdin_file, :stdout_file,
              :stderr_file, :metadata_file, :additional_files_archive_file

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
    cleanup(false)
  ensure
    call_callback
  end

  private

  def initialize_workdir
    @box_id = submission.id % 2147483647
    @cgroups = (!submission.enable_per_process_and_thread_time_limit || !submission.enable_per_process_and_thread_memory_limit) ? "--cg" : ""
    @workdir = `isolate #{cgroups} -b #{box_id} --init`.chomp
    @boxdir = workdir + "/box"
    @tmpdir = workdir + "/tmp"
    @source_file = boxdir + "/" + submission.language.source_file.to_s
    @stdin_file = workdir + "/" + STDIN_FILE_NAME
    @stdout_file = workdir + "/" + STDOUT_FILE_NAME
    @stderr_file = workdir + "/" + STDERR_FILE_NAME
    @metadata_file = workdir + "/" + METADATA_FILE_NAME
    @additional_files_archive_file = boxdir + "/" + ADDITIONAL_FILES_ARCHIVE_FILE_NAME

    [stdin_file, stdout_file, stderr_file, metadata_file].each do |f|
      initialize_file(f)
    end

    File.open(source_file, "wb") { |f| f.write(submission.source_code) } unless submission.is_project
    File.open(stdin_file, "wb") { |f| f.write(submission.stdin) }

    extract_archive
    @oj_internal_metadata = load_oj_internal_metadata
  end

  def initialize_file(file)
    `sudo touch #{file} && sudo chown $(whoami): #{file}`
  end

  def extract_archive
    return unless submission.additional_files?

    File.open(additional_files_archive_file, "wb") { |f| f.write(submission.additional_files) }

    command = "isolate #{cgroups} \
    -s \
    -b #{box_id} \
    --stderr-to-stdout \
    -t 2 \
    -x 1 \
    -w 4 \
    -k #{Config::MAX_STACK_LIMIT} \
    -p#{Config::MAX_MAX_PROCESSES_AND_OR_THREADS} \
    #{submission.enable_per_process_and_thread_time_limit ? (cgroups.present? ? "--no-cg-timing" : "") : "--cg-timing"} \
    #{submission.enable_per_process_and_thread_memory_limit ? "-m " : "--cg-mem="}#{Config::MAX_MEMORY_LIMIT} \
    -f #{Config::MAX_EXTRACT_SIZE} \
    --run \
    -- /usr/bin/unzip -n -qq #{ADDITIONAL_FILES_ARCHIVE_FILE_NAME} \
    "

    puts "[#{DateTime.now}] Extracting archive for submission #{submission.token} (#{submission.id}):"
    puts command.gsub(/\s+/, " ")
    puts

    `#{command}`

    File.delete(additional_files_archive_file)
  end

  def compile
    unless submission.is_project
      return :success unless submission.language.compile_cmd
    end

    compile_script = boxdir + "/" + "compile"
    if submission.is_project
      unless File.file?(compile_script)
        return :success # If compile script does not exist then this project does not need to be compiled.
      end
    else
      compiler_options = submission.compiler_options.to_s.strip.encode("UTF-8", invalid: :replace).gsub(/[$&;<>|`]/, "")
      File.open(compile_script, "w") { |f| f.write("#{submission.language.compile_cmd % compiler_options}") }
    end

    compile_output_file = workdir + "/" + "compile_output.txt"
    initialize_file(compile_output_file)

    command = "isolate #{cgroups} \
    -s \
    -b #{box_id} \
    -M #{metadata_file} \
    --stderr-to-stdout \
    -i /dev/null \
    -t #{Config::MAX_CPU_TIME_LIMIT} \
    -x 0 \
    -w #{Config::MAX_WALL_TIME_LIMIT} \
    -k #{Config::MAX_STACK_LIMIT} \
    -p#{Config::MAX_MAX_PROCESSES_AND_OR_THREADS} \
    #{submission.enable_per_process_and_thread_time_limit ? (cgroups.present? ? "--no-cg-timing" : "") : "--cg-timing"} \
    #{submission.enable_per_process_and_thread_memory_limit ? "-m " : "--cg-mem="}#{Config::MAX_MEMORY_LIMIT} \
    -f #{Config::MAX_MAX_FILE_SIZE} \
    -E HOME=/tmp \
    -E PATH=\"/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\" \
    -E LANG -E LANGUAGE -E LC_ALL -E JUDGE0_HOMEPAGE -E JUDGE0_SOURCE_CODE -E JUDGE0_MAINTAINER -E JUDGE0_VERSION \
    -d /etc:noexec \
    --run \
    -- /bin/bash compile > #{compile_output_file} \
    "

    puts "[#{DateTime.now}] Compiling submission #{submission.token} (#{submission.id}):"
    puts command.gsub(/\s+/, " ")
    puts

    `#{command}`
    process_status = $?

    compile_output = File.read(compile_output_file)
    compile_output = nil if compile_output.empty?
    submission.compile_output = compile_output

    metadata = get_metadata

    reset_metadata_file

    files_to_remove = [compile_output_file]
    files_to_remove << compile_script unless submission.is_project
    files_to_remove.each do |f|
      `sudo rm -rf #{f}`
    end

    return :success if process_status.success?

    if metadata[:status] == "TO"
      submission.compile_output = "Compilation time limit exceeded."
    end

    submission.finished_at ||= DateTime.now
    submission.time = nil
    submission.wall_time = nil
    submission.memory = nil
    submission.stdout = nil
    submission.stderr = nil
    submission.exit_code = nil
    submission.exit_signal = nil
    submission.message = nil
    submission.status = Status.ce
    submission.save

    :failure
  end

  def run
    run_script = boxdir + "/" + "run"
    unless submission.is_project
      command_line_arguments = submission.command_line_arguments.to_s.strip.encode("UTF-8", invalid: :replace).gsub(/[$&;<>|`]/, "")
      File.open(run_script, "w") { |f| f.write("#{submission.language.run_cmd} #{command_line_arguments}") }
    end

    command = "isolate #{cgroups} \
    -s \
    -b #{box_id} \
    -M #{metadata_file} \
    #{submission.redirect_stderr_to_stdout ? "--stderr-to-stdout" : ""} \
    #{submission.enable_network ? "--share-net" : ""} \
    -t #{submission.cpu_time_limit} \
    -x #{submission.cpu_extra_time} \
    -w #{submission.wall_time_limit} \
    -k #{submission.stack_limit} \
    -p#{submission.max_processes_and_or_threads} \
    #{submission.enable_per_process_and_thread_time_limit ? (cgroups.present? ? "--no-cg-timing" : "") : "--cg-timing"} \
    #{submission.enable_per_process_and_thread_memory_limit ? "-m " : "--cg-mem="}#{submission.memory_limit} \
    -f #{submission.max_file_size} \
    -E HOME=/tmp \
    -E PATH=\"/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\" \
    -E LANG -E LANGUAGE -E LC_ALL -E JUDGE0_HOMEPAGE -E JUDGE0_SOURCE_CODE -E JUDGE0_MAINTAINER -E JUDGE0_VERSION \
    -d /etc:noexec \
    --run \
    -- /bin/bash run \
    < #{stdin_file} > #{stdout_file} 2> #{stderr_file} \
    "

    puts "[#{DateTime.now}] Running submission #{submission.token} (#{submission.id}):"
    puts command.gsub(/\s+/, " ")
    puts

    `#{command}`

    `sudo rm #{run_script}` unless submission.is_project
  end

  def verify
    submission.finished_at ||= DateTime.now

    metadata = get_metadata

    program_stdout = File.read(stdout_file)
    program_stdout = nil if program_stdout.empty?

    program_stderr = File.read(stderr_file)
    program_stderr = nil if program_stderr.empty?

    submission.time = metadata[:time]
    submission.wall_time = metadata[:"time-wall"]
    submission.memory = reported_memory_kb(metadata)
    submission.stdout = program_stdout
    submission.stderr = program_stderr
    submission.exit_code = metadata[:exitcode].try(:to_i) || 0
    submission.exit_signal = metadata[:exitsig].try(:to_i)
    submission.message = metadata[:message]
    submission.status = determine_status(metadata[:status], submission.exit_signal)

    if submission.status == Status.boxerr &&
       (
         submission.message.to_s.match(/^execve\(.+\): Exec format error$/) ||
         submission.message.to_s.match(/^execve\(.+\): No such file or directory$/) ||
         submission.message.to_s.match(/^execve\(.+\): Permission denied$/)
       )
      submission.status = Status.exeerr
    end
  end

  def cleanup(raise_exception = true)
    fix_permissions
    `sudo rm -rf #{boxdir}/* #{tmpdir}/*`
    [stdin_file, stdout_file, stderr_file, metadata_file].each do |f|
      `sudo rm -rf #{f}`
    end
    `isolate #{cgroups} -b #{box_id} --cleanup`
    raise "Cleanup of sandbox #{box_id} failed." if raise_exception && Dir.exist?(workdir)
  end

  def reset_metadata_file
    `sudo rm -rf #{metadata_file}`
    initialize_file(metadata_file)
  end

  def fix_permissions
    `sudo chown -R $(whoami): #{boxdir}`
  end

  def call_callback
    return unless submission.callback_url.present?

    serialized_submission = ActiveModelSerializers::SerializableResource.new(
      submission,
      {
        serializer: SubmissionSerializer,
        base64_encoded: true,
        fields: SubmissionSerializer.default_fields
      }
    ).to_json

    Config::CALLBACKS_MAX_TRIES.times do
      begin
        response = HTTParty.put(
          submission.callback_url,
          body: serialized_submission,
          headers: {
            "Content-Type" => "application/json"
          },
          timeout: Config::CALLBACKS_TIMEOUT
        )
        break
      rescue Exception => e
      end
    end
  rescue Exception => e
  end

  def get_metadata
    File.read(metadata_file).split("\n").collect do |e|
      { e.split(":").first.to_sym => e.split(":")[1..-1].join(":") }
    end.reduce({}, :merge)
  end

  def determine_status(status, exit_signal)
    if status == "TO"
      Status.tle
    elsif status == "SG"
      Status.find_runtime_error_by_status_code(exit_signal)
    elsif status == "RE"
      Status.nzec
    elsif status == "XX"
      Status.boxerr
    elsif submission.expected_output.nil? || strip(submission.expected_output) == strip(submission.stdout)
      Status.ac
    else
      Status.wa
    end
  end

  def strip(text)
    return nil unless text

    text.split("\n").collect(&:rstrip).join("\n").rstrip
  rescue ArgumentError
    text
  end

  def load_oj_internal_metadata
    metadata_path = File.join(boxdir, INTERNAL_METADATA_FILE_NAME)
    return {} unless File.file?(metadata_path)

    metadata = File.read(metadata_path).sub(/\A\uFEFF/, "")
    JSON.parse(metadata)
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

  def reported_memory_kb(metadata)
    metadata[:"max-rss"] || metadata[:"cg-mem"]
  end
end
