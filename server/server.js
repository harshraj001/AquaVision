import dotenv from 'dotenv';
import connectDB from './config/db.js';
import { createApp } from './http/createApp.js';

dotenv.config();

const app = createApp();
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`🚀 AquaVision Server running on port ${PORT}`);
});

connectDB().catch(() => {}); // the reason is logged, and requests try again

// Vercel starts the server from here
export default app;
