import { createApp } from './app.js';
import { config } from './config.js';
import { connectDb } from './db.js';

const app = createApp();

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

  app.listen(config.port, () => {
    console.log(`ManaVoice AI server listening on http://localhost:${config.port}`);
  });
}

start();
