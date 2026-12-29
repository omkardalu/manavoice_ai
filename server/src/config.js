import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT) || 3001,
  mongodbUri: process.env.MONGODB_URI || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || '',
  sarvamApiKey: process.env.SARVAM_API_KEY || '',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
};
