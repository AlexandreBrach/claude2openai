FROM node:20.19 AS builder
RUN npm install -g @anthropic-ai/claude-code
RUN mkdir -p /svc/app
WORKDIR /svc/app
COPY ./code/package.json* ./
COPY ./yarn.lock* ./
RUN yarn install 
COPY code/ .
RUN yarn build

CMD ["yarn", "start"]
EXPOSE 80
