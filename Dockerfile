FROM public.ecr.aws/docker/library/node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY src/agent ./src/agent
COPY src/fixtures/replay.ts ./src/fixtures/
COPY src/evals/cases.ts ./src/evals/
COPY src/runtime ./src/runtime
COPY src/runtime.ts src/env.ts ./src/
USER node
EXPOSE 8080
CMD ["node", "src/runtime.ts"]
