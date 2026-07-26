FROM node:22-alpine

WORKDIR /app

# أدوات بناء better-sqlite3 عند عدم توفر نسخة مسبقة البناء
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
# قاعدة البيانات على قرص دائم - اربطوا Volume على /data في منصة الاستضافة
ENV DB_PATH=/data/whatsapplulu.db

EXPOSE 3000
CMD ["node", "src/server.js"]
