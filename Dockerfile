# Tree Host in a container, for the staging site on Google Cloud Run (same project as Firebase)
# and for the Render web service that serves treehost.online. See deploy/staging/README.md.
# The website itself still has no npm packages: just Node and the source.
FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY staff-docs ./staff-docs
COPY creator-kit ./creator-kit
COPY content ./content
COPY minecraft-plugin/TreeHostStaff.jar ./minecraft-plugin/TreeHostStaff.jar

# The Discord bot shares this container with the website, so one service runs both: Render bills per
# service and the bot listens on no port, so a second one would only add cost. deploy/render-start.js
# starts the pair and keeps the bot's failures away from the website.
#
# The manifests are copied before the source so this install is cached and does not repeat on every
# code change. It is the one npm install in the image, and it is discord.js, not the website's.
COPY discord-bot/package.json discord-bot/package-lock.json ./discord-bot/
RUN cd discord-bot && npm ci --omit=dev
COPY discord-bot/src ./discord-bot/src
COPY deploy/render-start.js ./deploy/render-start.js

# The persistent disk's mount point on Render. Two things live here, and both are things that only
# exist as files: the bot's record of the Discord server it built, and TREEHOST_DATA - which holds
# moderation evidence and support-chat attachments. With TREEHOST_DATA on /tmp those were wiped by
# every deploy, so an appeal could lose the evidence it turned on. The chown is what makes it writable: this image drops to the
# `node` user below, and a disk mounted over a root-owned directory would leave the bot unable to
# save - so the directory is created and handed to `node` while we are still root.
RUN mkdir -p /var/data && chown node:node /var/data

ENV NODE_ENV=production \
    TREEHOST_HOST=0.0.0.0 \
    TREEHOST_PORT=8080 \
    TREEHOST_DATA=/var/data/treehost \
    TREEHOST_ISOLATION=off \
    TREEHOST_TRUST_PROXY=1 \
    BOT_STATE_FILE=/var/data/state.json
EXPOSE 8080
USER node
# Starts the website and, when DISCORD_TOKEN is set, the Discord bot alongside it. With no token it
# runs the website alone. Override with `node src/server.js` to rule the bot out entirely.
CMD ["node", "deploy/render-start.js"]
