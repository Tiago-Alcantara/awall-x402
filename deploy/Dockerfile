# One image for every Node process in the stack: the gateway, the demo origin
# and the console's build and preview. docker-compose.yml overrides the command
# per service, so the image is built once.
#
# .dockerignore keeps node_modules, .git and local .env files out of the build
# context, so the install below is the one that decides the dependency tree.
FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
ENV AWALL_PORT=8402
EXPOSE 8402
CMD ["pnpm", "--filter", "@awall/gateway", "start"]

# Coolify cannot bind-mount repo files (relative mounts resolve to
# /data/coolify/applications/<uuid>/, not the checkout), so the edge
# config is baked into a caddy image for the Coolify compose only.
FROM caddy:2 AS caddy
COPY deploy/Caddyfile.coolify /etc/caddy/Caddyfile
COPY deploy/site.caddy /etc/caddy/site.caddy
