import express from 'express';
import cors from 'cors';

import stateRoutes from '../routes/stateRoutes.js';
import simulationRoutes from '../routes/simulationRoutes.js';
import exportRoutes from '../routes/exportRoutes.js';
import connectDB, { databaseStatus, needsDatabase } from '../config/db.js';
import { onlyPlainText } from '../middleware/validate.js';

// Everything the app does, without the port, so the tests can use it. This file
// is not called app.js: Vercel would take it for the one that starts the server.
export const setUpApp = (app, { database = needsDatabase } = {}) => {
    app.disable('x-powered-by');

    // Behind Render or another proxy, the visitor's address is in a header.
    // TRUST_PROXY says how many proxies there are, so the limits count visitors
    // and not the proxy. Vercel and Render always have one.
    app.set('trust proxy', Number(process.env.TRUST_PROXY ?? (process.env.VERCEL || process.env.RENDER ? 1 : 0)));

    // "?district=Pune" is text. "?district[$ne]=x" would be a database command,
    // so the simple parser is used, which only makes text.
    app.set('query parser', 'simple');

    app.use(cors());
    app.use(express.json({ limit: '10kb' }));
    app.use(onlyPlainText);

    app.use('/api/states', database, stateRoutes);
    app.use('/api/simulation', database, simulationRoutes);
    app.use('/api/export', database, exportRoutes);

    app.get('/api/health', async (req, res) => {
        if (process.env.MONGODB_URI) await connectDB().catch(() => {});
        res.json({
            status: 'ok',
            message: 'AquaVision India API is running',
            database: databaseStatus(),
            timestamp: new Date().toISOString()
        });
    });

    app.use((req, res) => {
        res.status(404).json({ message: 'Route not found' });
    });

    app.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        // A broken or too large request is the sender's mistake, not a crash.
        if (err.status >= 400 && err.status < 500) {
            return res.status(err.status).json({ message: 'The request could not be read' });
        }
        console.error(err.stack);
        res.status(500).json({ message: 'Internal server error' });
    });

    return app;
};
