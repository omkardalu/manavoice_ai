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
      landmarkText: {
        type: String,
        default: '',
      },
      lat: {
        type: Number,
        default: null,
      },
      lng: {
        type: Number,
        default: null,
      },
      source: {
        type: String,
        enum: ['seeded', 'geocoded', null],
        default: null,
      },
      awaiting: {
        type: String,
        enum: ['confirm', 'nearby', 'triage', 'summary_confirm', null],
        default: null,
      },
      nearbyAsked: {
        type: Boolean,
        default: false,
      },
      originalText: {
        type: String,
        default: '',
      },
    },
    safetyWarned: {
      type: Boolean,
      default: false,
    },
    warningGiven: {
      type: Boolean,
      default: false,
    },
    warningText: {
      type: String,
      default: null,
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
    triage: {
      type: {
        type: String,
        default: null,
      },
      facts: {
        type: mongoose.Schema.Types.Mixed,
        default: () => ({}),
      },
      askedFacts: {
        type: [String],
        default: [],
      },
      lastAskedFact: {
        type: String,
        default: null,
      },
      questionCount: {
        type: Number,
        default: 0,
      },
      danger: {
        type: Boolean,
        default: false,
      },
      stage: {
        type: String,
        enum: ['collecting', 'confirming', null],
        default: null,
      },
    },
    situation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    memory: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

export const Session = mongoose.model('Session', sessionSchema);
