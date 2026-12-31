FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib lib
COPY public public
COPY gadgets gadgets
USER node
EXPOSE 8080
CMD ["node", "server.js"]
