import dotenv from 'dotenv';
import connectDB from './config/db.js';
import { createApp } from './app.js';

dotenv.config();

connectDB();

const PORT = process.env.PORT || 5000;

createApp().listen(PORT, () => {
    console.log(`🚀 AquaVision Server running on port ${PORT}`);
});
