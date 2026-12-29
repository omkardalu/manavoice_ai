import mongoose from 'mongoose';

export const INCIDENT_TYPES = [
  'live_wire_water',
  'fallen_pole',
  'power_outage',
  'water_leak',
  'blocked_drain',
  'gas_leak',
  'fire',
  'fallen_tree',
  'flooding',
  'canal_breach',
  'road_damage',
  'garbage',
  'dead_animal',
  'other',
];

export const INCIDENT_PRIORITIES = ['normal', 'high', 'critical'];

export const INCIDENT_STATUSES = [
  'open',
  'awaiting_verification',
  'verified',
  'reopened',
];

const incidentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: INCIDENT_TYPES,
      required: true,
    },
    landmarkId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Landmark',
      default: null,
    },
    landmarkText: {
      type: String,
      default: '',
      trim: true,
    },
    feederId: {
      type: String,
      default: null,
      trim: true,
    },
    ward: {
      type: String,
      default: null,
      trim: true,
    },
    waterZone: {
      type: String,
      default: null,
      trim: true,
    },
    reporters: {
      type: [String],
      default: [],
    },
    households: {
      type: Number,
      default: 1,
      min: 1,
    },
    priority: {
      type: String,
      enum: INCIDENT_PRIORITIES,
      default: 'normal',
    },
    status: {
      type: String,
      enum: INCIDENT_STATUSES,
      default: 'open',
    },
    activeKey: {
      type: String,
      default: null,
    },
    etaMinutes: {
      type: Number,
      default: null,
    },
    locationStatus: {
      type: String,
      enum: ['resolved', 'geocoded', 'needs_review'],
      default: 'resolved',
    },
    lat: {
      type: Number,
      default: null,
    },
    lng: {
      type: Number,
      default: null,
    },
    verifications: {
      type: [
        {
          _id: false,
          callerId: { type: String, required: true },
          answer: { type: String, default: '' },
          verdict: {
            type: String,
            enum: ['yes', 'no', 'unclear'],
            required: true,
          },
          round: { type: Number, default: 0 },
          respondedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    verificationRound: {
      type: Number,
      default: 0,
    },
    triageAnswers: {
      type: [
        {
          _id: false,
          fact: { type: String, required: true },
          question: { type: String, default: '' },
          answer: { type: String, default: '' },
        },
      ],
      default: [],
    },
    situation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

// At most one active (non-verified) incident per type + feeder, so concurrent
// callers can never create duplicates.
incidentSchema.index(
  { activeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { activeKey: { $type: 'string' } },
  }
);
incidentSchema.index({ type: 1, feederId: 1, status: 1, createdAt: -1 });

export const Incident = mongoose.model('Incident', incidentSchema);
