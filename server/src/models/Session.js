import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
  },
  { _id: false, timestamps: { createdAt: true, updatedAt: false } }
);

const sessionSchema = new mongoose.Schema(
  {
    callerId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    draft: {
      type: {
        type: String,
        default: null,
      },
      landmarkId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Landmark',
        default: null,
      },
    },
    safetyWarned: {
      type: Boolean,
      default: false,
    },
    language: {
      type: String,
      enum: ['te', 'tenglish'],
      default: 'tenglish',
    },
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
    },
  },
  { timestamps: true }
);

export const Session = mongoose.model('Session', sessionSchema);
