FROM node:18-alpine

WORKDIR /app

COPY backend/package*.json ./backend/
RUN cd backend && npm install --production

COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY assets/ ./assets/

WORKDIR /app/backend

EXPOSE 5000

CMD ["npm", "start"]
