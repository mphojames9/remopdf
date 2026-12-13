import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import NotificationBatch from '../models/NotificationBatch.js';
import { GROUPS, isId, parseNotificationInput } from '../lib/notifications.js';
import { countGroup, groupMemberIds } from '../lib/audience.js';

/*
 * Admin side of notifications. Mounted by routes/admin.js at /api/admin/notifications, after the admin checks and the
 * rate limit, so every route here already needs a signed-in admin.
 *
 *   GET    /api/admin/notifications?page=&limit=         -> { items, total, page, pages, limit }   what was sent, newest first
 *   GET    /api/admin/notifications/audience?group=      -> { group, count }                       how many people a group has right now
 *   POST   /api/admin/notifications                      -> { notification }                       send one
 *            { audience: { type: 'user', userId } | { type: 'group', group: 'all' | 'premium' | 'free' | 'admin' },
 *              title, message, tone?: 'info' | 'success' | 'warning', link?: '/path' | 'https://...' }
 *   DELETE /api/admin/notifications/:id                  -> { ok: true, removed }                  delete a send: it disappears for everyone
 *
 * A group is worked out at the moment of sending. Suspended accounts are never included. Every send, and the copy each
 * person got, is deleted automatically 30 days after it was sent (lib/notifications.js KEEP_DAYS, lib/retention.js).
 */

const router = Router();

const NOT_FOUND = { message: 'Notification not found.' };
const fail = (res, status, message) => res.status(status).json({ message });
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const INSERT_CHUNK = 1000;

// Mistakes are easy to make with a button that messages everyone, so sends are limited per admin.
const sendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => String(req.userId),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'You have sent a lot of notifications. Please wait a while and try again.' },
});

const personName = (u) => ({
  id: String(u._id),
  name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
  email: u.email,
});

/* GET /api/admin/notifications */
router.get('/', async (req, res, next) => {
  try {
    const page = Math.min(10000, Math.max(1, parseInt(req.query.page, 10) || 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT));

    const [rows, total] = await Promise.all([
      NotificationBatch.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      NotificationBatch.estimatedDocumentCount(),
    ]);

    const batchIds = rows.map((row) => row._id);
    const peopleIds = [...new Set(rows.flatMap((row) => [row.targetUser, row.sentBy]).filter(Boolean).map(String))];
    const [counts, people] = await Promise.all([
      batchIds.length
        ? Notification.aggregate([
            { $match: { batch: { $in: batchIds } } },
            { $group: { _id: '$batch', delivered: { $sum: 1 }, read: { $sum: { $cond: [{ $ifNull: ['$readAt', false] }, 1, 0] } } } },
          ])
        : [],
      peopleIds.length ? User.find({ _id: { $in: peopleIds } }).select('firstName lastName email').lean() : [],
    ]);
    const countOf = new Map(counts.map((c) => [String(c._id), c]));
    const personOf = new Map(people.map((p) => [String(p._id), personName(p)]));

    const items = rows.map((row) => {
      const c = countOf.get(String(row._id));
      return {
        id: String(row._id),
        title: row.title,
        message: row.message,
        tone: row.tone,
        link: row.link || '',
        audience:
          row.audienceType === 'group'
            ? { type: 'group', group: row.group }
            : { type: 'user', user: personOf.get(String(row.targetUser)) || null }, // null: the account was deleted since
        recipients: row.recipients,
        // Notifications expire or are dismissed over time, so "delivered" can be lower than "recipients" later on.
        read: c ? c.read : 0,
        sentBy: personOf.get(String(row.sentBy))?.name || 'Unknown admin',
        sentAt: row.createdAt,
      };
    });

    return res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/admin/notifications/audience?group=premium */
router.get('/audience', async (req, res, next) => {
  try {
    const group = typeof req.query.group === 'string' ? req.query.group : '';
    if (!GROUPS.includes(group)) return fail(res, 400, 'Choose a group.');
    return res.json({ group, count: await countGroup(group) });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/admin/notifications */
router.post('/', sendLimiter, async (req, res, next) => {
  try {
    const parsed = parseNotificationInput(req.body);
    if (!parsed.ok) return fail(res, 400, parsed.message);
    const { audience, title, message, tone, link } = parsed.value;

    // Who gets it.
    let recipientIds;
    let targetUser;
    if (audience.type === 'user') {
      const target = await User.findById(audience.userId).select('disabled firstName lastName email').lean();
      if (!target) return fail(res, 404, 'User not found.');
      if (target.disabled) return fail(res, 400, 'This account is suspended, so it cannot read notifications.');
      recipientIds = [target._id];
      targetUser = target._id;
    } else {
      recipientIds = await groupMemberIds(audience.group);
      if (recipientIds.length === 0) return fail(res, 400, 'Nobody is in that group right now.');
    }

    const batch = await NotificationBatch.create({
      title,
      message,
      tone,
      link,
      audienceType: audience.type,
      ...(audience.type === 'group' ? { group: audience.group } : { targetUser }),
      recipients: 0,
      sentBy: req.userId,
    });

    // One document per person, in chunks so a large group does not become one enormous write. The count saved on the
    // send is what was really delivered, even if something fails part-way.
    let delivered = 0;
    try {
      for (let i = 0; i < recipientIds.length; i += INSERT_CHUNK) {
        const chunk = recipientIds.slice(i, i + INSERT_CHUNK).map((user) => ({ user, batch: batch._id, title, message, tone, link }));
        await Notification.insertMany(chunk, { ordered: false });
        delivered += chunk.length;
      }
    } finally {
      await NotificationBatch.updateOne({ _id: batch._id }, { $set: { recipients: delivered } });
    }

    const to = audience.type === 'group' ? `group "${audience.group}"` : String(targetUser);
    console.info(`[admin] ${req.adminEmail} sent a notification to ${to} (${delivered} ${delivered === 1 ? 'person' : 'people'}): ${title}`);

    return res.status(201).json({
      notification: { id: String(batch._id), title, recipients: delivered },
    });
  } catch (err) {
    if (err.expose) return fail(res, err.status || 400, err.message);
    return next(err);
  }
});

/* DELETE /api/admin/notifications/:id   (delete a send for everyone it went to) */
router.delete('/:id', async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json(NOT_FOUND);
    const batch = await NotificationBatch.findById(req.params.id).select('title').lean();
    if (!batch) return res.status(404).json(NOT_FOUND);

    // The copies first: if the second step fails, the send is still in the history and can be recalled again.
    const { deletedCount } = await Notification.deleteMany({ batch: batch._id });
    await NotificationBatch.deleteOne({ _id: batch._id });

    console.info(`[admin] ${req.adminEmail} deleted the notification "${batch.title}" (${deletedCount} removed)`);
    return res.json({ ok: true, removed: deletedCount });
  } catch (err) {
    return next(err);
  }
});

export default router;
