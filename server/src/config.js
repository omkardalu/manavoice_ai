import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

export const config = {
  port: Number(process.env.PORT) || 3001,
  mongodbUri: process.env.MONGODB_URI || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || '',
  sarvamApiKey: process.env.SARVAM_API_KEY || '',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  adminKey: process.env.ADMIN_KEY || '',
  nominatimUserAgent:
    process.env.NOMINATIM_USER_AGENT ||
    'ManaVoiceAI/1.0 (+https://github.com/omkardalu/manavoice_ai)',
};
