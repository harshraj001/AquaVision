import crypto from 'crypto';
import Limit from '../models/Limit.js';

// Keeps the counts of express-rate-limit in the database.
export class DatabaseStore {
    constructor(name) {
        this.name = name;
        this.localKeys = false;
    }

    init({ windowMs }) {
        this.windowMs = windowMs;
    }

    // An address is personal, so only a fingerprint of it is stored
    id(key) {
        return `${this.name}:${crypto.createHash('sha256').update(key).digest('hex')}`;
    }

    async increment(key) {
        const now = new Date();
        const resetTime = new Date(now.getTime() + this.windowMs);
        // One step in the database, so that two requests at once both count.
        // A count whose time is over starts again at one.
        const running = { $gt: ['$resetTime', now] };
        const entry = await Limit.findOneAndUpdate(
            { _id: this.id(key) },
            [{
                $set: {
                    count: { $cond: [running, { $add: ['$count', 1] }, 1] },
                    resetTime: { $cond: [running, '$resetTime', resetTime] }
                }
            }],
            { upsert: true, returnDocument: 'after', updatePipeline: true, lean: true }
        );
        return { totalHits: entry.count, resetTime: entry.resetTime };
    }

    async decrement(key) {
        await Limit.updateOne({ _id: this.id(key), count: { $gt: 0 } }, { $inc: { count: -1 } });
    }

    async resetKey(key) {
        await Limit.deleteOne({ _id: this.id(key) });
    }
}
