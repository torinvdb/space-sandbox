FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm ci && npm prune --omit=dev
COPY viewer ./viewer
COPY recipes ./recipes
COPY schema ./schema
RUN ln -s /app/dist/cli.js /usr/local/bin/space-sandbox && chmod +x /app/dist/cli.js
WORKDIR /work
EXPOSE 4173
ENTRYPOINT ["space-sandbox"]
CMD ["help"]
