# Third-party notices

PixB is Copyright (c) 2026 Vulptik and licensed under [AGPL-3.0-only](LICENSE). Third-party components, fonts, and tools retain their own licenses.

## Fonts

- Lora, by Cyreal, including the Latin subset used by PixB. [SIL Open Font License and attribution](public/fonts/lora-LICENSE.txt)
- Source Sans 3, by Adobe, including the API reference face and the Latin subset used by PixB. [SIL Open Font License and attribution](public/fonts/source-sans-3-LICENSE.txt)
- JetBrains Mono, by JetBrains. [SIL Open Font License and attribution](public/fonts/jetbrains-mono-LICENSE.txt)

## Code and container components

- JavaScript dependencies are listed in [package-lock.json](package-lock.json) and carry their own license terms.
- Icons use Lucide and its Feather-derived artwork. [ISC and MIT notices](public/licenses/lucide-react.txt)
- The app container runs on Wolfi with the Node.js runtime from the official Node.js image. Node.js and its bundled components keep their licenses, shipped at `/usr/local/share/doc/node/LICENSE`; Wolfi packages keep their upstream licenses, recorded for each package in the image's package database at `/lib/apk/db/installed`.
- The app container builds separate `ffmpeg` and `ffprobe` executables, run as their own programs, under the GPL (version 2 or later). They include [x264](https://code.videolan.org/videolan/x264) (GPL-2.0-or-later), [zimg](https://github.com/sekrit-twc/zimg) (WTFPL) and [dav1d](https://code.videolan.org/videolan/dav1d) (BSD-2-Clause). Every source archive, license and the build configuration are under `/opt/pixb-media/share` in the image. The build recipe is in [docker/build-video-tools.sh](docker/build-video-tools.sh).
- PDF tiles are drawn with [@hyzyla/pdfium](https://github.com/hyzyla/pdfium) (MIT), which includes [PDFium](https://pdfium.googlesource.com/pdfium/) (BSD-3-Clause and Apache-2.0). Its notices ship with it, in `node_modules/@hyzyla/pdfium/THIRD_PARTY_NOTICES.md`.
- Sharp uses libvips, which has its own LGPL terms. The development toolchain also uses [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) under GPL-3.0-or-later.
- The companion database image is derived from the [official PostgreSQL image](https://hub.docker.com/_/postgres). PostgreSQL and packages inherited from Node.js, Debian, and Alpine retain their upstream licenses.

The README screenshot uses generated sample photographs.

## Source and trademarks

Source code: https://github.com/Vulptik/pixb

The PixB name and logo are trademarks of Vulptik and are not covered by these licenses. See [TRADEMARKS.md](TRADEMARKS.md).
