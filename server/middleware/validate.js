import { rateLimit } from 'express-rate-limit';
import { DatabaseStore } from './limitStore.js';

// Every value a visitor sends has to be text. A nested value such as
// {"stateCode": {"$ne": ""}} would reach the database as a command.
export const onlyPlainText = (req, res, next) => {
    const values = [...Object.values(req.query || {}), ...Object.values(req.body || {})];
    if (Array.isArray(req.body) || values.some(value => value !== null && typeof value === 'object')) {
        return res.status(400).json({ message: 'Only text values are allowed' });
    }
    next();
};

export const escapeHtml = (text) => String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Letters of any language, spaces and the marks that names use. Something that
// looks like a web address is refused: mail apps would turn it into a link, and
// the email comes from our account.
export const isName = (text) =>
    typeof text === 'string' &&
    /^[\p{L}\p{M}\p{N} .,'’()-]{1,80}$/u.test(text) &&
    !/[\p{L}\p{N}-]{2,}\.\p{L}{2,}/u.test(text);

export const isEmail = (text) =>
    typeof text === 'string' && text.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(text);

// One cell of a CSV file. A cell that starts with one of these signs would run
// as a formula when the file is opened in a spreadsheet.
export const csvCell = (value) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const limit = (windowMs, max, message, extra = {}) => rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message },
    ...extra
});

const HOUR = 60 * 60 * 1000;

// Exports send an email from our account, so there are few of them, both for
// one visitor and for one mailbox.
export const exportLimits = () => [
    limit(HOUR, 10, 'Too many exports. Please try again in an hour.', { store: new DatabaseStore('visitor') }),
    limit(24 * HOUR, 3, 'This address already got its exports for today.', {
        store: new DatabaseStore('mailbox'),
        keyGenerator: (req) => `to:${String(req.body?.email).trim().toLowerCase()}`
    })
];

export const readLimit = () => limit(60 * 1000, 600, 'Too many requests. Please slow down.');
