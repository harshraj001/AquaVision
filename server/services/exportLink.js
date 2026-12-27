import crypto from 'crypto';

const DAY = 24 * 60 * 60 * 1000;

// The link carries what to export and until when, signed so that nobody can
// change it. Nothing is kept in memory: on Vercel the download may reach
// another copy of the server than the one that sent the email.
const sign = (text) => {
    const secret = process.env.EXPORT_SECRET || process.env.MONGODB_URI;
    if (!secret) throw new Error('EXPORT_SECRET or MONGODB_URI is needed to sign export links');
    return crypto.createHmac('sha256', `aquavision export link ${secret}`).update(text).digest('base64url');
};

export const makeExportToken = ({ stateCode, district }, now = Date.now()) => {
    const text = Buffer.from(JSON.stringify({ stateCode, district: district || null, expiresAt: now + DAY })).toString('base64url');
    return `${text}.${sign(text)}`;
};

// Gives back what to export, or null when the link was not made by us.
export const readExportToken = (token) => {
    const [text, signature] = String(token).split('.');
    if (!text || !signature) return null;
    const given = Buffer.from(signature);
    const right = Buffer.from(sign(text));
    if (given.length !== right.length || !crypto.timingSafeEqual(given, right)) return null;
    return JSON.parse(Buffer.from(text, 'base64url').toString());
};
