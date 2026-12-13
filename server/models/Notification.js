import mongoose from 'mongoose';
import { KEEP_SECONDS } from '../lib/notifications.js';

// One document per person per send, so each person has their own read / dismissed state.
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'NotificationBatch', required: true },
    title: { type: String, required: true, maxlength: 80 },
    message: { type: String, required: true, maxlength: 1000 },
    tone: { type: String, enum: ['info', 'success', 'warning'], default: 'info' },
    // A path inside RemoPDF or an https address, checked in lib/notifications.js before it is saved.
    link: { type: String, default: '', maxlength: 300 },
    readAt: { type: Date },
  },
  { timestamps: true }
);

// "My notifications, newest first" and "how many are unread" are the two hot queries.
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, readAt: 1 });
// Recalling or counting a send looks it up by batch.
notificationSchema.index({ batch: 1 });
// The database removes old notifications by itself (30 days, see KEEP_DAYS), so the collection never grows without end.
// An older database may still hold this index with a longer time; lib/retention.js brings it in line at start-up.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

notificationSchema.set('toJSON', {
  transform: (doc, ret) => ({
    id: ret._id.toString(),
    title: ret.title,
    message: ret.message,
    tone: ret.tone,
    link: ret.link || '',
    read: Boolean(ret.readAt),
    createdAt: ret.createdAt,
  }),
});

export default mongoose.model('Notification', notificationSchema);
