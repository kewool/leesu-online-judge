FROM golang:1.25-bookworm AS build

WORKDIR /src

COPY go.mod go.sum ./
COPY cmd ./cmd
COPY internal ./internal

RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/loj-fastrunner ./cmd/loj-fastrunner \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/loj-sandboxd ./cmd/loj-sandboxd \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/loj-secure-exec ./cmd/loj-secure-exec

FROM swift:6.0-jammy

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_PATH=/usr/local/lib/node_modules

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        cargo \
        curl \
        gnupg \
        g++ \
        gcc \
        golang-go \
        mono-devel \
        nasm \
        ocaml-nox \
        openjdk-17-jdk-headless \
        php-cli \
        pypy3 \
        python3 \
        ruby-full \
        rustc \
        unzip \
        util-linux \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list \
    && curl -fsSL https://apt.llvm.org/llvm-snapshot.gpg.key | gpg --dearmor -o /usr/share/keyrings/llvm-snapshot.gpg \
    && echo "deb [signed-by=/usr/share/keyrings/llvm-snapshot.gpg] http://apt.llvm.org/jammy/ llvm-toolchain-jammy-20 main" > /etc/apt/sources.list.d/llvm.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends clang-20 nodejs \
    && curl -fsSL -o /tmp/kotlin-compiler.zip https://github.com/JetBrains/kotlin/releases/download/v2.0.21/kotlin-compiler-2.0.21.zip \
    && unzip -q /tmp/kotlin-compiler.zip -d /opt \
    && ln -sf /opt/kotlinc/bin/kotlinc /usr/local/bin/kotlinc \
    && ln -sf /opt/kotlinc/bin/kotlin /usr/local/bin/kotlin \
    && rm -f /tmp/kotlin-compiler.zip \
    && npm install -g typescript@4.9.5 taheui@0.2.1 \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /root/.npm \
    && groupadd --gid 50000 lojrunner \
    && useradd --uid 50000 --gid 50000 --create-home --home-dir /var/lib/loj-fastrunner lojrunner \
    && mkdir -p /var/lib/loj/testcase-cache /run/loj-fastrunner \
    && chown -R lojrunner:lojrunner /var/lib/loj /run/loj-fastrunner

COPY --from=build /out/loj-fastrunner /usr/local/bin/loj-fastrunner
COPY --from=build /out/loj-sandboxd /usr/local/bin/loj-sandboxd
COPY --from=build /out/loj-secure-exec /usr/local/bin/loj-secure-exec
COPY tools/loj-aheui-runner.js /usr/local/bin/loj-aheui-runner
COPY tools/loj-brainfuck.py /usr/local/bin/loj-brainfuck
COPY tools/loj-text-runner.py /usr/local/bin/loj-text-runner
COPY tools/loj-umjunsik.py /usr/local/bin/loj-umjunsik
RUN chmod 0755 /usr/local/bin/loj-aheui-runner /usr/local/bin/loj-brainfuck /usr/local/bin/loj-text-runner /usr/local/bin/loj-umjunsik

EXPOSE 4020

ENTRYPOINT ["/usr/local/bin/loj-fastrunner"]
