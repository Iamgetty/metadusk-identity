# Minimal Debian 12 distroless runtime; use a current Node 24.22.3 binary
# built against the same Bookworm ABI, and overlay the current Bookworm libssl3.
FROM gcr.io/distroless/nodejs24-debian12:nonroot@sha256:14d42e2511532589a7c7e01a753667a74fcc96266e137e8125006b87b0c32d0a AS runtime-base

FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
WORKDIR /workspace/apps/verification
RUN test "$(node --version)" = "v24.22.3"
COPY apps/verification/package.json apps/verification/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/verification/tsconfig.json ./tsconfig.json
COPY apps/verification/src ./src
COPY apps/verification/scripts/evidence-parser-launcher.c ./evidence-parser-launcher.c
RUN npm run build \
  && apt-get update \
  && apt-get install -y --no-install-recommends gcc libc6-dev \
  && apt-get install -y --only-upgrade libssl3 \
  && version_format='  && mkdir -p /out /out/libssl3-files \
  && gcc -static -O2 -Wall -Wextra -Werror -o /out/evidence-parser-launcher ./evidence-parser-launcher.c \
  && chmod 0555 /out/evidence-parser-launcher \
  && dpkg-query -L libssl3 | while IFS= read -r package_file; do \
       if [ -f "$package_file" ] || [ -L "$package_file" ]; then \
         mkdir -p "/out/libssl3-files$(dirname "$package_file")"; \
         cp -a "$package_file" "/out/libssl3-files$package_file"; \
       fi; \
     done \
  && dpkg-query -s libssl3 > /out/libssl3.status \
  && rm -rf /var/lib/apt/lists/*

FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS deps
WORKDIR /app/apps/verification
RUN test "$(node --version)" = "v24.22.3"
COPY apps/verification/package.json apps/verification/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
  && npm cache clean --force

FROM runtime-base AS runtime
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 NODE_OPTIONS=--max-old-space-size=256 METADUSK_PARSER_LAUNCHER=/app/evidence-parser-launcher
WORKDIR /app/apps/verification
# The shared-library files and dpkg status fragment come from the same patched
# Debian package; this is a real package update, not a scanner exception.
COPY --from=build /out/libssl3-files/ /
COPY --from=build /out/libssl3.status /var/lib/dpkg/status.d/libssl3
COPY --from=build /usr/local/bin/node /nodejs/bin/node
COPY --from=build /out/evidence-parser-launcher /app/evidence-parser-launcher
COPY --from=deps /app/apps/verification/node_modules ./node_modules
COPY apps/verification/package.json ./package.json
COPY --from=build /workspace/apps/verification/dist ./dist
COPY packages/verification-cli/catalog/products.json /app/packages/verification-cli/catalog/products.json
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:8080/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["dist/server.js"]
'{Version}' \
  && openssl_version="$(dpkg-query -W -f="$version_format" libssl3)" \
  && case "$openssl_version" in [0-9]*) ;; *) echo "Could not read the installed libssl3 package version." >&2; exit 1 ;; esac \
  && dpkg --compare-versions "$openssl_version" ge "3.0.22-1~deb12u2" \
  && mkdir -p /out /out/libssl3-files \
  && gcc -static -O2 -Wall -Wextra -Werror -o /out/evidence-parser-launcher ./evidence-parser-launcher.c \
  && chmod 0555 /out/evidence-parser-launcher \
  && dpkg-query -L libssl3 | while IFS= read -r package_file; do \
       if [ -f "$package_file" ] || [ -L "$package_file" ]; then \
         mkdir -p "/out/libssl3-files$(dirname "$package_file")"; \
         cp -a "$package_file" "/out/libssl3-files$package_file"; \
       fi; \
     done \
  && dpkg-query -s libssl3 > /out/libssl3.status \
  && rm -rf /var/lib/apt/lists/*

FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS deps
WORKDIR /app/apps/verification
RUN test "$(node --version)" = "v24.22.3"
COPY apps/verification/package.json apps/verification/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
  && npm cache clean --force

FROM runtime-base AS runtime
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 NODE_OPTIONS=--max-old-space-size=256 METADUSK_PARSER_LAUNCHER=/app/evidence-parser-launcher
WORKDIR /app/apps/verification
# The shared-library files and dpkg status fragment come from the same patched
# Debian package; this is a real package update, not a scanner exception.
COPY --from=build /out/libssl3-files/ /
COPY --from=build /out/libssl3.status /var/lib/dpkg/status.d/libssl3
COPY --from=build /usr/local/bin/node /nodejs/bin/node
COPY --from=build /out/evidence-parser-launcher /app/evidence-parser-launcher
COPY --from=deps /app/apps/verification/node_modules ./node_modules
COPY apps/verification/package.json ./package.json
COPY --from=build /workspace/apps/verification/dist ./dist
COPY packages/verification-cli/catalog/products.json /app/packages/verification-cli/catalog/products.json
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:8080/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["dist/server.js"]
