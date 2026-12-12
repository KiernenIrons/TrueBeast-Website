FROM debian:trixie-slim
ENV DEBIAN_FRONTEND=noninteractive

# non-free for 7zip-rar (opening .rar archives)
RUN sed -i 's/^Components: main$/Components: main non-free/' /etc/apt/sources.list.d/debian.sources

RUN apt-get update && apt-get install -y --no-install-recommends \
      nodejs ca-certificates curl unzip python3 python3-fonttools python3-brotli \
      ffmpeg imagemagick libheif1 libheif-plugin-libde265 libheif-plugin-aomenc libheif-plugin-dav1d ghostscript librsvg2-bin poppler-utils \
      libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui libreoffice-draw-nogui \
      pandoc 7zip 7zip-rar tar gzip bzip2 xz-utils \
      fonts-dejavu fonts-liberation2 fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp (standalone build, updated again on every boot) + deno, which yt-dlp needs for YouTube
RUN curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp \
    && curl -fsSL https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip -o /tmp/deno.zip \
    && unzip -q /tmp/deno.zip -d /usr/local/bin && rm /tmp/deno.zip

COPY policy.xml /tmp/policy.xml
RUN for d in /etc/ImageMagick-*; do cp /tmp/policy.xml "$d/policy.xml"; done \
    && (command -v 7z || ln -s "$(command -v 7zz)" /usr/local/bin/7z)

WORKDIR /app
COPY package.json formats.js server.js ./
CMD ["node", "server.js"]
