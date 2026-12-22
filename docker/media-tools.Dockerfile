# syntax=docker/dockerfile:1.7
# Development copies of PixB's media tools, built with the same recipe as the app image
# (docker/build-video-tools.sh). Used by `npm run media-tools:build`; never part of the app image.

# win-x64: cross-compiled with mingw-w64. Wolfi has no mingw toolchain, so this one target uses
# Debian; the FFmpeg configuration is identical.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS win64-build
# Removing zlib's import library makes -lz link the static one, so no zlib1.dll is needed.
RUN DEBIAN_FRONTEND=noninteractive apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      gcc-mingw-w64-x86-64 g++-mingw-w64-x86-64 binutils-mingw-w64-x86-64 libz-mingw-w64-dev \
      make nasm pkgconf meson ninja-build autoconf automake libtool git curl xz-utils \
      ca-certificates && \
    rm -rf /var/lib/apt/lists/* && \
    rm /usr/x86_64-w64-mingw32/lib/libz.dll.a
COPY docker/build-video-tools.sh /tmp/build-video-tools.sh
RUN PIXB_MEDIA_TARGET=win64 sh /tmp/build-video-tools.sh

FROM scratch AS win64
COPY --from=win64-build /opt/pixb-media /
