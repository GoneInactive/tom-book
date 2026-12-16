FROM node:24-alpine
WORKDIR /app
COPY package.json server.js sample-hunt.js ./
COPY public ./public
RUN mkdir /data && chown node:node /data
USER node
ENV PORT=8080 DATA_DIR=/data NODE_ENV=production
VOLUME /data
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "server.js"]
