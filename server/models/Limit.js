import mongoose from 'mongoose';

// How often something was done, for the limits on exports. It is in the
// database because on Vercel several copies of the server run side by side.
// MongoDB deletes each entry by itself when its time is over.
const limitSchema = new mongoose.Schema({
    _id: String,
    count: { type: Number, default: 0 },
    resetTime: { type: Date, index: { expires: 0 } }
}, { versionKey: false });

const Limit = mongoose.model('Limit', limitSchema);

export default Limit;
