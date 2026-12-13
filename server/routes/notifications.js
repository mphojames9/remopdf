import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Notification from '../models/Notification.js';
import requireAuth from '../middleware/requireAuth.js';
import { isId } from '../lib/notifications.js';

/*
 * A signed-in person's own notifications. Mounted at /api/notifications. Every query is filtered by req.userId, so
 * nobody can read, change or delete someone else's.
 *
 *   GET    /api/notifications?limit=&page=   -> { items, unread, total, page, pages, limit }   newest first
 *   GET    /api/notifications/unread-count   -> { unread }                                      small and cheap, polled by the bell
 *   POST   /api/notifications/read-all       -> { ok: true, unread: 0 }
 *   POST   /api/notifications/:id/read       -> { ok: true, unread }
 *   DELETE /api/notifications/:id            -> { ok: true, unread }                            dismiss
 */

const router = Router();

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

// Per signed-in account (the bell asks about once a minute), not per IP, so people sharing a network do not share a limit.
router.use(requireAuth);
router.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 90,
    keyGenerator: (req) => String(req.userId),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many requests. Please wait a moment.' },
  })
);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const unreadFor = (userId) => Notification.countDocuments({ user: userId, readAt: { $exists: false } });

router.get('/unread-count', async (req, res, next) => {
  try {
    return res.json({ unread: await unreadFor(req.userId) });
  } catch (err) {
    return next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const page = Math.min(1000, Math.max(1, parseInt(req.query.page, 10) || 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT));

    const [rows, total, unread] = await Promise.all([
      Notification.find({ user: req.userId }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      Notification.countDocuments({ user: req.userId }),
      unreadFor(req.userId),
    ]);

    return res.json({ items: rows.map((row) => row.toJSON()), unread, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  } catch (err) {
    return next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await Notification.updateMany({ user: req.userId, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
    return res.json({ ok: true, unread: 0 });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Notification not found.' });
    const result = await Notification.updateOne({ _id: req.params.id, user: req.userId, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
    // Already read is fine too; only a notification that is not yours (or gone) is a 404.
    if (result.matchedCount === 0 && !(await Notification.exists({ _id: req.params.id, user: req.userId }))) {
      return res.status(404).json({ message: 'Notification not found.' });
    }
    return res.json({ ok: true, unread: await unreadFor(req.userId) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Notification not found.' });
    const result = await Notification.deleteOne({ _id: req.params.id, user: req.userId });
    if (result.deletedCount === 0) return res.status(404).json({ message: 'Notification not found.' });
    return res.json({ ok: true, unread: await unreadFor(req.userId) });
  } catch (err) {
    return next(err);
  }
});

export default router;
