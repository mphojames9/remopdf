import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import NotificationBatch from '../models/NotificationBatch.js';
import { KEEP_DAYS, KEEP_SECONDS, expiryCutoff } from './notifications.js';

/*
 * Keeps the "delete after 30 days" rule true on a database that already exists.
 *
 * The TTL index (models/Notification.js, models/NotificationBatch.js) is what normally deletes old notifications. But
 * MongoDB refuses to create an index again with a different time, so a database that was set up when notifications were
 * kept for 90 days would keep the old rule for ever. startRetention() therefore:
 *   1. changes the existing TTL index in place (collMod), which is safe to run on every start,
 *   2. deletes anything already past the limit right away, instead of waiting for MongoDB's once-a-minute check, and
 *   3. repeats that sweep every few hours while the server runs.
 */

const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;
const NAMESPACE_NOT_FOUND = 26; // the collection does not exist yet: it is created later with the right index
const INDEX_NOT_FOUND = 27; // no such index yet: Mongoose creates it with the right time

const MODELS = [Notification, NotificationBatch];

async function syncTtl(model) {
  // Wait for Mongoose's own index build first. If it failed because an older index has a different time, that is
  // exactly what is fixed below.
  await model.init().catch(() => {});
  try {
    await mongoose.connection.db.command({
      collMod: model.collection.name,
      index: { keyPattern: { createdAt: 1 }, expireAfterSeconds: KEEP_SECONDS },
    });
  } catch (err) {
    if (err.code === NAMESPACE_NOT_FOUND || err.code === INDEX_NOT_FOUND) return;
    throw err;
  }
}

/** Deletes every notification (and send) that is KEEP_DAYS old or older. Resolves to { notifications, sends }. */
export async function purgeExpired(now = Date.now()) {
  const filter = { createdAt: { $lte: expiryCutoff(now) } };
  const [notifications, sends] = await Promise.all([Notification.deleteMany(filter), NotificationBatch.deleteMany(filter)]);
  return { notifications: notifications.deletedCount || 0, sends: sends.deletedCount || 0 };
}

async function sweep() {
  try {
    const { notifications, sends } = await purgeExpired();
    if (notifications || sends) console.info(`[notifications] removed ${notifications} notification(s) and ${sends} send(s) older than ${KEEP_DAYS} days`);
  } catch (err) {
    console.warn('[notifications] clean-up failed, will try again later:', err.message);
  }
}

/** Call once, after the database is connected. Never throws: a failure here must not stop the server. */
export async function startRetention() {
  for (const model of MODELS) {
    try {
      await syncTtl(model);
    } catch (err) {
      console.warn(`[notifications] could not set the ${KEEP_DAYS}-day limit on ${model.collection.name}:`, err.message);
    }
  }
  await sweep();
  // unref(): this timer alone never keeps the process alive.
  setInterval(sweep, SWEEP_EVERY_MS).unref();
}
