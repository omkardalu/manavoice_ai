import mongoose from 'mongoose';

const landmarkSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    aliases: {
      type: [String],
      default: [],
    },
    feederId: {
      type: String,
      required: true,
      trim: true,
    },
    ward: {
      type: String,
      required: true,
      trim: true,
    },
    waterZone: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

export const Landmark = mongoose.model('Landmark', landmarkSchema);
