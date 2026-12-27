import { test, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.TRUST_PROXY = '1';
process.env.EXPORT_SECRET = 'only for the tests';
import nodemailer from 'nodemailer';
import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { setUpApp } from '../http/setUpApp.js';
import Well from '../models/Well.js';
import StateConfig from '../models/StateConfig.js';
import Limit from '../models/Limit.js';
import { makeExportToken } from '../services/exportLink.js';
import { csvCell, isName } from '../middleware/validate.js';

// The database and the mail server are stood in for, so nothing is really sent.
const sent = [];
const asked = [];
const wells = [{
    wellId: 'W1', stateCode: 'MH', district: 'Pune', block: '=HYPERLINK("x")', criticalDepth: 40,
    coordinates: { lat: 18.5, lng: 73.8 }, soilProfile: ['Topsoil', 'Sand'],
    readings: [{ date: '2024-01-01', depth: 10 }, { date: '2024-01-11', depth: 20 }]
}];
const find = (query) => {
    asked.push(query);
    const found = wells.filter(w => w.stateCode === query.stateCode && (!query.district || w.district === query.district));
    return Object.assign(Promise.resolve(found), { lean: async () => found, select: async () => found });
};
mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (mail) => { sent.push(mail); return { messageId: '1' }; } }));
mock.method(StateConfig, 'findOne', async (query) => { asked.push(query); return query.stateCode === 'MH' ? { name: 'Maharashtra' } : null; });
mock.method(Well, 'find', find);
mock.method(Well, 'findOne', async (query) => { asked.push(query); return wells[0]; });
mock.method(Well, 'exists', async (query) => wells.some(w => w.district === query.district));
const counts = new Map();
mock.method(Limit, 'findOneAndUpdate', async ({ _id }) => {
    counts.set(_id, (counts.get(_id) || 0) + 1);
    return { count: counts.get(_id), resetTime: new Date(Date.now() + 60000) };
});
mock.method(console, 'log', () => {});

// Every test is a new visitor, so the limits of one do not reach the next.
let server, base, visitor = 0;
beforeEach(async () => {
    server?.close();
    sent.length = asked.length = 0;
    visitor++;
    server = setUpApp(express(), { database: (req, res, next) => next() }).listen(0, '127.0.0.1');
    await new Promise(done => server.once('listening', done));
    base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const post = (body) => fetch(`${base}/export/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${visitor}` }, body: JSON.stringify(body)
});
const good = { stateCode: 'MH', district: 'Pune', name: "Asha D'Souza", email: 'asha@example.com' };

test('an export is emailed and its file can be downloaded', async () => {
    assert.equal((await post(good)).status, 200);
    assert.equal(sent.length, 1);
    assert.match(sent[0].html, /Asha D&#39;Souza/);
    const token = sent[0].html.match(/download\/([\w.-]+)/)[1];
    const file = await fetch(`${base}/export/download/${token}`);
    assert.equal(file.headers.get('content-disposition'), 'attachment; filename="aquavision_MH_Pune.csv"');
    const row = (await file.text()).split('\n')[1];
    assert.equal(row, `W1,MH,Pune,"'=HYPERLINK(""x"")",18.5,73.8,40,Topsoil > Sand,2024-01-01; 2024-01-11,10; 20`);
});

test('an export link works on another copy of the server, but not when changed or old', async () => {
    const get = (token) => fetch(`${base}/export/download/${token}`);
    const token = makeExportToken({ stateCode: 'MH', district: 'Pune' });
    assert.equal((await get(token)).status, 200);
    const [, signature] = token.split('.');
    const other = Buffer.from(JSON.stringify({ stateCode: 'KA', district: null, expiresAt: Date.now() + 1000 })).toString('base64url');
    for (const bad of [`${other}.${signature}`, other, 'x', `${token}x`]) assert.equal((await get(bad)).status, 404, bad);
    assert.equal((await get(makeExportToken({ stateCode: 'MH' }, Date.now() - 25 * 60 * 60 * 1000))).status, 410);
});

test('without a database the answer says so, and the server keeps running', async () => {
    const alone = setUpApp(express(), { database: (req, res) => res.status(503).json({ message: 'no database' }) }).listen(0, '127.0.0.1');
    await new Promise(done => alone.once('listening', done));
    const at = `http://127.0.0.1:${alone.address().port}/api`;
    assert.equal((await fetch(`${at}/states`)).status, 503);
    const health = async () => (await (await fetch(`${at}/health`)).json()).database;
    assert.equal(await health(), 'MONGODB_URI is not set');
    mock.method(console, 'error', () => {});
    process.env.MONGODB_URI = 'nonsense';
    assert.equal(await health(), 'MONGODB_URI is not a valid address');
    process.env.MONGODB_URI = 'mongodb+srv://asha:secret@cluster.invalid/x';
    assert.equal(await health(), 'the address in MONGODB_URI does not exist');
    delete process.env.MONGODB_URI;
    alone.close();
});

test('nobody can put their own content or links into our email', async () => {
    for (const change of [
        { name: '<a href="https://bad.example">Win</a>' },
        { name: 'Visit bad.example now' },
        { name: 'x'.repeat(81) },
        { district: '<b>Pune</b>' },
        { email: 'a@example.com,b@example.com' },
        { email: ['a@example.com'] }
    ]) assert.ok((await post({ ...good, ...change })).status >= 400, JSON.stringify(change));
    assert.equal(sent.length, 0);
});

test('one mailbox gets at most three exports a day', async () => {
    for (let i = 0; i < 3; i++) assert.equal((await post({ ...good, email: 'ravi@example.com' })).status, 200);
    assert.equal((await post({ ...good, email: 'RAVI@example.com' })).status, 429);
    assert.equal(sent.length, 3);
});

test('one visitor gets at most ten exports an hour', async () => {
    for (let i = 0; i < 10; i++) assert.equal((await post({ ...good, email: `a${i}@example.com` })).status, 200);
    assert.equal((await post({ ...good, email: 'b@example.com' })).status, 429);
});

test('a database command never reaches the database', async () => {
    assert.equal((await post({ ...good, stateCode: { $ne: '' } })).status, 400);
    assert.equal(asked.length, 0);
    await fetch(`${base}/simulation/MH?date=2024-01-06&district[$ne]=x`);
    assert.ok(asked.every(query => Object.values(query).every(value => typeof value === 'string')));
});

test('depths between two readings are worked out, and the range has an end', async () => {
    const day = await (await fetch(`${base}/simulation/MH?date=2024-01-06&district=Pune`)).json();
    assert.equal(day.wells[0].depth, 15);
    const line = await (await fetch(`${base}/simulation/MH/W1?startDate=2024-01-01&endDate=2024-01-11`)).json();
    assert.equal(line.timeSeries.length, 11);
    assert.equal((await fetch(`${base}/simulation/MH/W1?startDate=0001-01-01&endDate=9999-01-01`)).status, 400);
    assert.equal((await fetch(`${base}/simulation/MH?date=never`)).status, 400);
});

test('a broken request gets a clear answer', async () => {
    const answer = await fetch(`${base}/export/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    assert.equal(answer.status, 400);
    assert.equal((await answer.json()).message, 'The request could not be read');
});

test('names and cells', () => {
    for (const name of ['Ravi', 'आशा शर्मा', 'J. R. Rao', 'Anne-Marie O’Neil']) assert.ok(isName(name), name);
    assert.equal(csvCell(-3.5), '-3.5');
    assert.equal(csvCell('-cmd'), "'-cmd");
});

test('Vercel can find the file that starts the server', () => {
    const start = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    assert.match(start, /from 'express'/);
    assert.match(start, /export default app/);
    for (const name of ['app.js', 'index.js']) assert.ok(!existsSync(new URL(`../${name}`, import.meta.url)), name);
});
