# Third-party notices

PixB is Copyright (c) 2026 Vulptik and licensed under [AGPL-3.0-only](LICENSE). License texts follow the [REUSE](https://reuse.software) layout in [LICENSES](LICENSES) and [REUSE.toml](REUSE.toml). Third-party components, fonts, and tools retain their own licenses.

## Fonts

- Lora, by Cyreal, including the Latin subset used by PixB. Copyright 2011 The Lora Project Authors, with Reserved Font Name "Lora". [OFL-1.1](LICENSES/OFL-1.1.txt)
- Source Sans 3, by Adobe, including the API reference face and the Latin subset used by PixB. Copyright 2010-2023 Adobe, with Reserved Font Name "Source"; Source is a trademark of Adobe. [OFL-1.1](LICENSES/OFL-1.1.txt)
- JetBrains Mono, by JetBrains. Copyright 2020 The JetBrains Mono Project Authors. [OFL-1.1](LICENSES/OFL-1.1.txt)

## Code and container components

- JavaScript dependencies are listed in [package-lock.json](package-lock.json) and carry their own license terms.
- Icons use Lucide (ISC) and its Feather-derived artwork (MIT); both notices are under [Lucide icons](#lucide-icons).
- The TrueNAS logo on the website comes from [Simple Icons](https://github.com/simple-icons/simple-icons). [CC0-1.0](LICENSES/CC0-1.0.txt). TrueNAS and its logo are trademarks of their owner.
- The app container runs on Wolfi with the Node.js runtime from the official Node.js image. Node.js and its bundled components keep their licenses, shipped at `/usr/local/share/doc/node/LICENSE`; Wolfi packages keep their upstream licenses, recorded for each package in the image's package database at `/lib/apk/db/installed`.
- The app container builds separate `ffmpeg` and `ffprobe` executables, run as their own programs, under the GPL (version 2 or later). They include [x264](https://code.videolan.org/videolan/x264) (GPL-2.0-or-later), [zimg](https://github.com/sekrit-twc/zimg) (WTFPL) and [dav1d](https://code.videolan.org/videolan/dav1d) (BSD-2-Clause). Every source archive, license and the build configuration are under `/opt/pixb-media/share` in the image. The build recipe is in [docker/build-video-tools.sh](docker/build-video-tools.sh).
- PDF tiles are drawn with [@hyzyla/pdfium](https://github.com/hyzyla/pdfium) (MIT), which includes [PDFium](https://pdfium.googlesource.com/pdfium/) (BSD-3-Clause and Apache-2.0). Its notices ship with it, in `node_modules/@hyzyla/pdfium/THIRD_PARTY_NOTICES.md`.
- Sharp uses libvips, which has its own LGPL terms. The development toolchain also uses [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) under GPL-3.0-or-later.
- The companion database image is derived from the [official PostgreSQL image](https://hub.docker.com/_/postgres). PostgreSQL and packages inherited from Node.js, Debian, and Alpine retain their upstream licenses.

The README screenshot uses generated sample photographs.

## Lucide icons

### ISC License (Lucide)

```text
Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### MIT License (Feather-derived icons)

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

```text
Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Source and trademarks

Source code: https://github.com/Vulptik/pixb

The PixB name and logo are trademarks of Vulptik and are not covered by these licenses. See [TRADEMARKS.md](TRADEMARKS.md).
