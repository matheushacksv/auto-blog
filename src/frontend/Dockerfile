# syntax=docker/dockerfile:1

# ---------- deps: só o lockfile, para o cache sobreviver a mudanças no código ----------
FROM oven/bun:1.4-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
# --ignore-scripts: o postinstall (nuxt prepare) precisa do código, que ainda não está aqui.
RUN bun install --frozen-lockfile --ignore-scripts

# ---------- build: gera .output (servidor Nitro autocontido) ----------
FROM deps AS build
COPY . .
RUN bun run build

# ---------- runtime: Node puro + .output, sem node_modules nem código-fonte ----------
FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
