FROM judge0/judge0:1.13.1

USER root

COPY infra/judge0/overrides/isolate_job_memory_metric.rb /api/config/initializers/isolate_job_memory_metric.rb
COPY infra/judge0/overrides/isolate_job_compile_artifacts.rb /api/config/initializers/isolate_job_compile_artifacts.rb

RUN sed -i 's|http://deb.debian.org/debian|http://archive.debian.org/debian|g' /etc/apt/sources.list \
  && sed -i 's|http://security.debian.org/debian-security|http://archive.debian.org/debian-security|g' /etc/apt/sources.list \
  && sed -i '/buster-updates/d' /etc/apt/sources.list \
  && printf 'Acquire::Check-Valid-Until "false";\n' > /etc/apt/apt.conf.d/99archive

RUN apt-get update \
  && apt-get install -y --no-install-recommends pypy3 \
  && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /judge0-artifacts \
  && chown judge0:judge0 /judge0-artifacts

USER judge0
