import mongoose from 'mongoose';

export const INCIDENT_TYPES = [
  'live_wire_water',
  'fallen_pole',
  'power_outage',
  'water_leak',
  'blocked_drain',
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
    etaMinutes: {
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
          respondedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export const Incident = mongoose.model('Incident', incidentSchema);
