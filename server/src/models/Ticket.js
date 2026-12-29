import mongoose from 'mongoose';

export const TICKET_DEPARTMENTS = [
  'energy',
  'water_supply',
  'drainage',
  'works',
  'sanitation',
  'water_resources',
  'fire',
  'medical',
  'police',
  'gas',
  'needs_review',
];
export const TICKET_STATUSES = ['locked', 'ready', 'done'];

const ticketSchema = new mongoose.Schema(
  {
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      required: true,
      index: true,
    },
    key: {
      type: String,
      default: null,
    },
    department: {
      type: String,
      enum: TICKET_DEPARTMENTS,
      required: true,
    },
    step: {
      type: Number,
      required: true,
      min: 1,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    dependsOn: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Ticket' }],
      default: [],
    },
    status: {
      type: String,
      enum: TICKET_STATUSES,
      default: 'locked',
    },
  },
  { timestamps: true }
);

ticketSchema.index({ incidentId: 1, key: 1 });

export const Ticket = mongoose.model('Ticket', ticketSchema);
