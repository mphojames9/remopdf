import User from '../models/User.js';
import Payment from '../models/Payment.js';
import { accessFromPayments } from './plans.js';
import { MAX_RECIPIENTS } from './notifications.js';

/*
 * Works out who a group is. Suspended accounts are never part of a group: they cannot sign in, so they could not read it.
 *
 *   all      everyone who is not suspended
 *   premium  everyone whose Premium is running right now (same rule as the Users screen: lib/plans.js)
 *   free     everyone else
 *   admin    every admin
 */

// Ids (strings) of everyone whose Premium is running now. Payments of deleted accounts are in here too, so callers
// always match the result against the User collection.
async function premiumIds() {
  const payments = await Payment.find({ status: 'success' }).select('user paidAt createdAt accessDays expiresAt').lean();
  const byUser = new Map();
  for (const payment of payments) {
    const key = String(payment.user);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(payment);
  }
  const ids = [];
  for (const [key, list] of byUser) if (accessFromPayments(list).premium) ids.push(key);
  return ids;
}

// The query that matches a group's members.
async function groupQuery(group) {
  const active = { disabled: { $ne: true } };
  if (group === 'all') return active;
  if (group === 'admin') return { ...active, role: 'admin' };
  const paying = await premiumIds();
  return { ...active, _id: group === 'premium' ? { $in: paying } : { $nin: paying } };
}

/** How many people are in the group right now. */
export async function countGroup(group) {
  return User.countDocuments(await groupQuery(group));
}

/** The ids of the people in the group right now. Throws an error with status 400 if there are too many. */
export async function groupMemberIds(group) {
  const rows = await User.find(await groupQuery(group)).select('_id').limit(MAX_RECIPIENTS + 1).lean();
  if (rows.length > MAX_RECIPIENTS) {
    throw Object.assign(new Error(`That group has more than ${MAX_RECIPIENTS} people. Send to a smaller group.`), { status: 400, expose: true });
  }
  return rows.map((row) => row._id);
}
