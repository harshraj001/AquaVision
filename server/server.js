// Vercel starts the server from this file. It finds it by its name and by the
// import of express, so both have to stay.
import express from 'express';
import dotenv from 'dotenv';
import connectDB from './config/db.js';
import { setUpApp } from './http/setUpApp.js';

dotenv.config();

const app = setUpApp(express());
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`🚀 AquaVision Server running on port ${PORT}`);
});

connectDB().catch(() => {}); // the reason is logged, and requests try again

export default app;
