import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp, parseAllowedOrigins } from './app.js';
import { config } from './config.js';
import { connectDb } from './db.js';

let io = null;

const app = createApp({
  onIncidentUpdated: (payload) => {
    if (io) {
      io.emit('incident:updated', payload);
    }
  },
});

const allowedOrigins = parseAllowedOrigins(config.clientUrl);
const httpServer = http.createServer(app);
io = new SocketIOServer(httpServer, {
  cors: {
    origin: allowedOrigins.length <= 1 ? allowedOrigins[0] || '*' : allowedOrigins,
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  socket.emit('connected', { ok: true });
});

async function start() {
  if (config.mongodbUri) {
    try {
      await connectDb(config.mongodbUri);
      console.log('MongoDB connected');
    } catch (err) {
      console.error('MongoDB connection failed:', err.message);
    }
  } else {
    console.warn('MONGODB_URI is not set; starting without database connection.');
  }

  httpServer.listen(config.port, '0.0.0.0', () => {
    console.log(`ManaVoice AI server listening on http://0.0.0.0:${config.port}`);
  });
}

start();
