require_dependency Rails.root.join("app/jobs/isolate_job").to_s

# Keep cgroup memory limits for sandbox enforcement, but report max-rss to callers.
module Judge0MaxRssMemoryPatch
  private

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

    # Keep Judge0's existing exec-format handling unchanged.
    if submission.status == Status.boxerr &&
       (
         submission.message.to_s.match(/^execve\(.+\): Exec format error$/) ||
         submission.message.to_s.match(/^execve\(.+\): No such file or directory$/) ||
         submission.message.to_s.match(/^execve\(.+\): Permission denied$/)
       )
      submission.status = Status.exeerr
    end
  end

  def reported_memory_kb(metadata)
    metadata[:"max-rss"] || metadata[:"cg-mem"]
  end
end

Rails.application.config.to_prepare do
  IsolateJob.prepend(Judge0MaxRssMemoryPatch) unless IsolateJob.ancestors.include?(Judge0MaxRssMemoryPatch)
end
