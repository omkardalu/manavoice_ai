import mongoose from 'mongoose';

export const TICKET_DEPARTMENTS = ['energy', 'water', 'municipal'];
export const TICKET_STATUSES = ['locked', 'ready', 'done'];

const ticketSchema = new mongoose.Schema(
  {
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      required: true,
      index: true,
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
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ticket',
      default: null,
    },
    status: {
      type: String,
      enum: TICKET_STATUSES,
      default: 'locked',
    },
  },
  { timestamps: true }
);

export const Ticket = mongoose.model('Ticket', ticketSchema);
