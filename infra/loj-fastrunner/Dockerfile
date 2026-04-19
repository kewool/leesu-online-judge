FROM golang:1.25-bookworm AS build

WORKDIR /src

COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal

RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/loj-fastrunner ./cmd/loj-fastrunner

FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates g++ python3 util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 50000 lojrunner \
    && useradd --uid 50000 --gid 50000 --create-home --home-dir /var/lib/loj-fastrunner lojrunner \
    && mkdir -p /var/lib/loj/testcase-cache /run/loj-fastrunner \
    && chown -R lojrunner:lojrunner /var/lib/loj /run/loj-fastrunner

COPY --from=build /out/loj-fastrunner /usr/local/bin/loj-fastrunner

EXPOSE 4020

ENTRYPOINT ["/usr/local/bin/loj-fastrunner"]
