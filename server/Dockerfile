FROM node:24-bookworm-slim
WORKDIR /app/server
COPY *.mjs ./
ENV PORT=3939 HOST=0.0.0.0 DATA_DIR=/data STATIC_DIR=/app/web-pwa
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3939
CMD ["node","index.mjs"]
