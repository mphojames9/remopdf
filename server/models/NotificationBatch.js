import mongoose from 'mongoose';
import { KEEP_SECONDS } from '../lib/notifications.js';

// One document per send: what an admin wrote and who it went to. It is the admin panel's "Sent" history, and what lets a
// mistaken send be recalled. The copy each person sees lives in the Notification collection.
const batchSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 80 },
    message: { type: String, required: true, maxlength: 1000 },
    tone: { type: String, enum: ['info', 'success', 'warning'], default: 'info' },
    link: { type: String, default: '', maxlength: 300 },
    audienceType: { type: String, enum: ['user', 'group'], required: true },
    // Set when audienceType is "group".
    group: { type: String, enum: ['all', 'premium', 'free', 'admin'] },
    // Set when audienceType is "user".
    targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // How many people it was delivered to. A group is worked out at the moment of sending: people who join later do not get it.
    recipients: { type: Number, default: 0 },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// The admin's "Sent" list is newest first (this index serves that too, read backwards). A send is removed with the
// notifications it created, so the history never keeps a message longer than the people who got it.
batchSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

export default mongoose.model('NotificationBatch', batchSchema);
