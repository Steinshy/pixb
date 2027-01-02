#!/bin/sh
set -eu

# PixB media tools: ffmpeg + ffprobe sharing one set of libav* libraries, with x264, zimg and
# dav1d linked statically into them. Every library, encoder, muxer, filter and protocol below
# has a reason next to it; anything without one stays out.
# Updating a version or hash requires rerunning the real codec, rotation, HEIC and HDR checks.

# linux: the app image (native amd64/arm64). win64: the same build cross-compiled with mingw-w64,
# for Windows development only (`npm run media-tools:build`).
target=${PIXB_MEDIA_TARGET:-linux}
case "$target" in
  linux)
    host=
    ;;
  win64)
    host=x86_64-w64-mingw32
    ;;
  *)
    echo "Unknown PIXB_MEDIA_TARGET: $target" >&2
    exit 1
    ;;
esac

prefix=/opt/pixb-media
deps=/tmp/pixb-deps
src=/tmp/pixb-src
mkdir -p "$deps" "$src" "$prefix/share/source" "$prefix/share/licenses"

ffmpeg_version=9.1
ffmpeg_sha256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
# x264 has no releases: pin a commit of its `stable` branch.
x264_commit=b35605ace3ddf7c1a5d67a2eb553f034aef41d55
zimg_version=3.0.6
zimg_sha256=be89390f13a5c9b2388ce0f44a5e89364a20c1c57ce46d382b1fcc3967057577
dav1d_version=1.5.5
dav1d_sha256=ca96b1d0ba3f01f55de7231d775892b64994ba061aaeeaaa4f662a390b3abf9e

fetch() {
  curl --fail --location --retry 3 --connect-timeout 30 "$1" -o "$2"
}

# Report every mismatch at once, so a version bump needs one build to learn all the new hashes.
hash_errors=0
verify() {
  actual=$(sha256sum "$2" | cut -d' ' -f1)
  if [ "$actual" != "$1" ]; then
    echo "sha256 mismatch for $(basename "$2"): expected '${1}', got '${actual}'" >&2
    hash_errors=$((hash_errors + 1))
  fi
}

fetch "https://ffmpeg.org/releases/ffmpeg-${ffmpeg_version}.tar.xz" "$src/ffmpeg.tar.xz"
fetch "https://github.com/sekrit-twc/zimg/archive/refs/tags/release-${zimg_version}.tar.gz" \
  "$src/zimg.tar.gz"
fetch "https://downloads.videolan.org/pub/videolan/dav1d/${dav1d_version}/dav1d-${dav1d_version}.tar.xz" \
  "$src/dav1d.tar.xz"
verify "$ffmpeg_sha256" "$src/ffmpeg.tar.xz"
verify "$zimg_sha256" "$src/zimg.tar.gz"
verify "$dav1d_sha256" "$src/dav1d.tar.xz"
[ "$hash_errors" -eq 0 ] || exit 1

# A commit id verifies the checkout itself; generated GitLab archives are not byte-stable.
git init -q "$src/x264"
git -C "$src/x264" fetch -q --depth 1 https://code.videolan.org/videolan/x264.git "$x264_commit"
git -C "$src/x264" checkout -q FETCH_HEAD
[ "$(git -C "$src/x264" rev-parse HEAD)" = "$x264_commit" ]
git -C "$src/x264" archive --format=tar.gz --prefix="x264-${x264_commit}/" HEAD \
  > "$prefix/share/source/x264-${x264_commit}.tar.gz"

export PKG_CONFIG_PATH="$deps/lib/pkgconfig"
jobs=$(nproc)
# Cross-compile arguments for each build system; empty for the native Linux build.
autotools_host=
x264_host=
ffmpeg_host=
meson_cross=
if [ -n "$host" ]; then
  autotools_host="--host=$host"
  x264_host="--host=$host --cross-prefix=$host-"
  # The C++ runtime is linked into the DLLs, so Windows needs no mingw runtime DLLs.
  ffmpeg_host="--target-os=mingw32 --arch=x86_64 --cross-prefix=$host- --pkg-config=pkg-config \
    --extra-ldflags=-static-libgcc --extra-ldflags=-static-libstdc++"
  # Only our own cross-built libraries; never the build machine's Linux ones.
  export PKG_CONFIG_LIBDIR="$PKG_CONFIG_PATH"
  cat > "$src/meson-cross.txt" <<EOF
[binaries]
c = '$host-gcc'
cpp = '$host-g++'
ar = '$host-ar'
strip = '$host-strip'
windres = '$host-windres'
[host_machine]
system = 'windows'
cpu_family = 'x86_64'
cpu = 'x86_64'
endian = 'little'
EOF
  meson_cross="--cross-file=$src/meson-cross.txt"
fi

# x264: H.264 encoder for browser playback renditions. 8-bit 4:2:0 only (what browsers play);
# no CLI, so none of its input/output format support is built.
(
  cd "$src/x264"
  # shellcheck disable=SC2086 # host flags are deliberately split into arguments
  ./configure $x264_host --prefix="$deps" --enable-static --enable-pic --disable-cli \
    --bit-depth=8 --chroma-format=420 \
    --disable-opencl --disable-avs --disable-swscale --disable-lavf \
    --disable-ffms --disable-gpac --disable-lsmash
  make -j "$jobs"
  make install
)

# zimg: `zscale`, the colorspace/transfer conversion needed to tone-map HDR to SDR.
mkdir -p "$src/zimg"
tar -xzf "$src/zimg.tar.gz" --strip-components=1 -C "$src/zimg"
(
  cd "$src/zimg"
  ./autogen.sh
  # shellcheck disable=SC2086
  ./configure $autotools_host --prefix="$deps" --enable-static --disable-shared --with-pic \
    --disable-example --disable-testapp --disable-unit-test
  make -j "$jobs"
  make install
)

# dav1d: AV1 decoder (AVIF stills, AV1 video). Static, so the image no longer depends on the
# distribution's libdav1d soname.
mkdir -p "$src/dav1d"
tar -xJf "$src/dav1d.tar.xz" --strip-components=1 -C "$src/dav1d"
# shellcheck disable=SC2086
meson setup $meson_cross "$src/dav1d/build" "$src/dav1d" --prefix="$deps" --libdir=lib \
  --buildtype=release --default-library=static -Denable_tools=false -Denable_tests=false \
  -Denable_examples=false -Db_staticpic=true
ninja -C "$src/dav1d/build" install

mkdir -p "$src/ffmpeg"
tar -xJf "$src/ffmpeg.tar.xz" --strip-components=1 -C "$src/ffmpeg"
cd "$src/ffmpeg"

# Inputs: every native demuxer, parser and video decoder stays, so any upload still gets a
# thumbnail and a playable copy (HEIF/HEIC stills with tile grids need >= 8.1; HEVC is FFmpeg's
# native decoder). The exceptions are the playlist and index demuxers (hls, concat, vobsub): they
# open other files named inside them, and PixB reads one file at a time.
# Subtitle decoders are out: PixB never reads or burns in subtitle tracks.
# Audio decoders cover what cameras, phones and the web record: AAC, AC-3/E-AC-3, MPEG audio,
# Opus, Vorbis, FLAC, every PCM, ALAC and APAC (iPhone), AMR (older phones), DV (camcorders),
# WMA v1/v2 and the ADPCM kinds of older cameras. A video whose sound is anything else (game,
# broadcast and archival codecs) still gets a playable copy, without sound. Every name below must
# match FFmpeg's list: an unmatched one fails the build instead of silently keeping a decoder.
audio_off=eightsvx_exp,eightsvx_fib,aac_fixed,ac3_fixed,acelp_kelvin,'adpcm_*',ahx,als,ape
audio_off=$audio_off,aptx,aptx_hd,'atrac*','binkaudio_*',bmv_audio,bonk,cbd2_dpcm,comfortnoise
audio_off=$audio_off,cook,derf_dpcm,dfpwm,dolby_e,'dsd_*',dsicinaudio,dss_sp,dst,dca,evrc
audio_off=$audio_off,fastaudio,ffwavesynth,ftr,g723_1,g728,g729,gremlin_dpcm,gsm,gsm_ms,hca,hcom
audio_off=$audio_off,iac,ilbc,imc,interplay_dpcm,interplay_acm,mace3,mace6,metasound,misc4,mlp
audio_off=$audio_off,mp3adu,mp3adufloat,mp3on4,mp3on4float,msnsiren,mpc7,mpc8,nellymoser,on2avc
audio_off=$audio_off,osq,paf_audio,qcelp,qdm2,qdmc,qoa,ra_144,ra_288,ralf,rka,roq_dpcm,s302m,sbc
audio_off=$audio_off,sdx2_dpcm,shorten,sipr,siren,smackaud,sol_dpcm,speex,tak,truehd,truespeech
audio_off=$audio_off,tta,twinvq,vmdaudio,wady_dpcm,wavarc,wavpack,ws_snd1,wmalossless,wmapro
audio_off=$audio_off,wmavoice,xan_dpcm,xma1,xma2
# Outputs: PNG frames for Sharp (posters, stills, decoded HEIC) and H.264 + AAC in MP4 for
# playback. swresample is the AAC encoder's resampler.
# Filters: scale/setsar (resize), xstack (HEIF tile-grid join), setparams (restores the color
# tags the grid join drops), zscale + tonemap (HDR to SDR), aresample (audio for AAC). The CLI
# adds the rotation, crop and format filters it inserts on its own (see -print_graphs_file).
# Protocols: files only, plus the pipe a playable-copy encode reports its progress through.
# --pkg-config-flags=--static pulls in zimg's C++ runtime for the static link; zimg.pc omits the
# math library it also needs (-lm).
# shellcheck disable=SC2086
./configure $ffmpeg_host \
  --prefix="$prefix" \
  --enable-gpl \
  --disable-autodetect --enable-zlib --enable-libdav1d --enable-libx264 --enable-libzimg \
  --pkg-config-flags=--static --extra-libs=-lm \
  --enable-shared --disable-static \
  --disable-programs --enable-ffmpeg --enable-ffprobe \
  --disable-doc --disable-debug --disable-network --disable-avdevice \
  --disable-decoder=ssa,ass,dvbsub,dvdsub,ccaption,pgssub,jacosub,microdvd,movtext,mpl2,pjs \
  --disable-decoder=realtext,sami,stl,srt,subrip,subviewer,subviewer1,text,vplayer,webvtt,xsub \
  --disable-decoder="$audio_off" \
  --disable-demuxer=hls,concat,vobsub \
  --enable-decoder=adpcm_ima_qt,adpcm_ima_wav,adpcm_ms \
  --disable-encoders --enable-encoder=png,libx264,aac \
  --disable-muxers --enable-muxer=image2,mp4 \
  --disable-filters \
  --enable-filter=scale,setsar,xstack,setparams,zscale,tonemap,mergeplanes,colorchannelmixer,aresample \
  --disable-protocols --enable-protocol=file,pipe \
  --disable-hwaccels > configure.out 2>&1 || {
  cat configure.out >&2
  tail -n 40 ffbuild/config.log >&2
  exit 1
}
# Configure only warns when a whole option matches nothing, so check each name or pattern here.
set -f
for name in $(printf '%s' "$audio_off" | tr ',' ' '); do
  pattern=$(printf '%s' "$name" | tr 'a-z' 'A-Z' | sed 's/\*/[A-Z0-9_]*/g')
  if ! grep -Eq "^#define CONFIG_${pattern}_DECODER 0\$" config_components.h; then
    echo "Not an FFmpeg decoder, or not disabled: $name" >&2
    grep -E "^#define CONFIG_[A-Z0-9_]*${pattern}[A-Z0-9_]*_DECODER " config_components.h >&2 || true
    exit 1
  fi
done
set +f
for name in HLS CONCAT VOBSUB; do
  if ! grep -Eq "^#define CONFIG_${name}_DEMUXER 0\$" config_components.h; then
    echo "Demuxer not disabled: $name" >&2
    exit 1
  fi
done
make -j "$jobs"
make install

# Keep only the two programs and the shared libraries they load: no headers, pkg-config files,
# examples or unversioned development symlinks.
rm -rf "$prefix/include" "$prefix/lib/pkgconfig" "$prefix/share/ffmpeg"
if [ "$target" = win64 ]; then
  # Windows finds DLLs next to the executable; lib/ only holds import libraries.
  rm -rf "$prefix/lib" "$prefix"/bin/*.lib
  "$host-strip" "$prefix"/bin/*.exe "$prefix"/bin/*.dll
else
  find "$prefix/lib" -maxdepth 1 -name 'lib*.so' -type l -delete
  strip "$prefix/bin/ffmpeg" "$prefix/bin/ffprobe"
  strip --strip-unneeded "$prefix"/lib/lib*.so.*
  # Relative library lookup, so the same tree works in /opt/pixb-media and in a dev tools/ folder.
  # Set after linking: configure's own quoting turns `$$ORIGIN` into a process id.
  patchelf --set-rpath '$ORIGIN/../lib' "$prefix/bin/ffmpeg" "$prefix/bin/ffprobe"
  for lib in "$prefix"/lib/lib*.so.*; do
    [ -L "$lib" ] || patchelf --set-rpath '$ORIGIN' "$lib"
  done
fi

# GPL: ship every source archive, license and the exact build configuration.
cp COPYING.GPLv2 LICENSE.md "$prefix/share/licenses/"
cp "$src/x264/COPYING" "$prefix/share/licenses/x264-COPYING"
cp "$src/zimg/COPYING" "$prefix/share/licenses/zimg-COPYING"
cp "$src/dav1d/COPYING" "$prefix/share/licenses/dav1d-COPYING"
cp "$src/ffmpeg.tar.xz" "$prefix/share/source/ffmpeg-${ffmpeg_version}.tar.xz"
cp "$src/zimg.tar.gz" "$prefix/share/source/zimg-${zimg_version}.tar.gz"
cp "$src/dav1d.tar.xz" "$prefix/share/source/dav1d-${dav1d_version}.tar.xz"
cp "$0" "$prefix/share/source/build-video-tools.sh"
# Read from the build tree, so a cross-compiled binary doesn't have to run here.
sed -n 's/^#define FFMPEG_CONFIGURATION "\(.*\)"$/\1/p' config.h | tr ' ' '\n' \
  > "$prefix/share/buildconf.txt"
cat > "$prefix/share/source/README.txt" <<EOF
FFmpeg ${ffmpeg_version}  https://ffmpeg.org/releases/ffmpeg-${ffmpeg_version}.tar.xz  sha256 ${ffmpeg_sha256}
x264 ${x264_commit}  https://code.videolan.org/videolan/x264 (stable branch)
zimg ${zimg_version}  https://github.com/sekrit-twc/zimg  sha256 ${zimg_sha256}
dav1d ${dav1d_version}  https://downloads.videolan.org/pub/videolan/dav1d/  sha256 ${dav1d_sha256}
Built by build-video-tools.sh in this folder.
EOF
