FROM judge0/compilers:1.4.0 AS production

ENV JUDGE0_HOMEPAGE="https://judge0.com"
LABEL homepage=$JUDGE0_HOMEPAGE

ENV JUDGE0_SOURCE_CODE="https://github.com/judge0/judge0"
LABEL source_code=$JUDGE0_SOURCE_CODE

ENV JUDGE0_MAINTAINER="Herman Zvonimir Dosilovic <hermanz.dosilovic@gmail.com>"
LABEL maintainer=$JUDGE0_MAINTAINER

ENV PATH="/usr/local/ruby-2.7.0/bin:/opt/.gem/bin:$PATH"
ENV GEM_HOME="/opt/.gem/"

RUN sed -i 's|http://deb.debian.org/debian|http://archive.debian.org/debian|g' /etc/apt/sources.list && \
    sed -i 's|http://security.debian.org/debian-security|http://archive.debian.org/debian-security|g' /etc/apt/sources.list && \
    sed -i '/buster-updates/d' /etc/apt/sources.list && \
    printf 'Acquire::Check-Valid-Until "false";\n' > /etc/apt/apt.conf.d/99archive

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      cron \
      libpq-dev \
      pypy3 \
      sudo && \
    rm -rf /var/lib/apt/lists/* && \
    echo "gem: --no-document" > /root/.gemrc && \
    gem install bundler:2.1.4 && \
    npm install -g --unsafe-perm aglio@2.3.0

EXPOSE 2358

WORKDIR /api

COPY infra/judge0/Gemfile infra/judge0/Gemfile.lock ./
RUN bundle config set without 'development test' && \
    RAILS_ENV=production bundle

COPY infra/judge0/agricius ./agricius
COPY infra/judge0/app ./app
COPY infra/judge0/bin ./bin
COPY infra/judge0/config ./config
COPY infra/judge0/config.ru ./config.ru
COPY infra/judge0/cron /etc/cron.d
COPY infra/judge0/db ./db
COPY infra/judge0/docker-entrypoint.sh ./docker-entrypoint.sh
COPY infra/judge0/lib ./lib
COPY infra/judge0/public ./public
COPY infra/judge0/Rakefile ./Rakefile
COPY infra/judge0/scripts ./scripts
COPY infra/judge0/vendor ./vendor

RUN sed -i 's/\r$//' /api/docker-entrypoint.sh /api/agricius /api/config.ru && \
    find /api/bin /api/scripts -type f -exec sed -i 's/\r$//' {} + && \
    find /etc/cron.d -type f -exec sed -i 's/\r$//' {} + && \
    chmod +x /api/docker-entrypoint.sh /api/agricius && \
    find /api/bin /api/scripts -type f -exec chmod +x {} +

RUN cat /etc/cron.d/* | crontab -

ENTRYPOINT ["/api/docker-entrypoint.sh"]
CMD ["/api/scripts/server"]

RUN useradd -u 1000 -m -r judge0 && \
    echo "judge0 ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers && \
    mkdir -p /api/log /api/tmp /judge0-artifacts && \
    touch /api/log/production.log && \
    chown judge0:judge0 /api/log/production.log && \
    chown judge0: /api/tmp/ && \
    chown judge0:judge0 /api/log && \
    chown judge0:judge0 /judge0-artifacts

USER judge0

ENV JUDGE0_VERSION="1.13.1"
LABEL version=$JUDGE0_VERSION

FROM production AS development

CMD ["sleep", "infinity"]

FROM production AS runtime
