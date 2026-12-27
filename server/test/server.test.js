import { test, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.TRUST_PROXY = '1';
import nodemailer from 'nodemailer';
import { createApp } from '../app.js';
import Well from '../models/Well.js';
import StateConfig from '../models/StateConfig.js';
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
mock.method(console, 'log', () => {});

// Every test is a new visitor, so the limits of one do not reach the next.
let server, base, visitor = 0;
beforeEach(async () => {
    server?.close();
    sent.length = asked.length = 0;
    visitor++;
    server = createApp().listen(0, '127.0.0.1');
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
    const token = sent[0].html.match(/download\/([0-9a-f]{64})/)[1];
    const file = await fetch(`${base}/export/download/${token}`);
    assert.equal(file.headers.get('content-disposition'), 'attachment; filename="aquavision_MH_Pune.csv"');
    const row = (await file.text()).split('\n')[1];
    assert.equal(row, `W1,MH,Pune,"'=HYPERLINK(""x"")",18.5,73.8,40,Topsoil > Sand,2024-01-01; 2024-01-11,10; 20`);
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
