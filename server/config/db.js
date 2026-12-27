import mongoose from 'mongoose';

let connecting = null;

// Connects once and keeps the connection. After a failure the next request
// tries again: stopping the whole server would turn every answer into a crash.
const connectDB = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  connecting ??= mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    .then((conn) => console.log(`MongoDB Connected: ${conn.connection.host}`))
    .catch((error) => {
      console.error(`Database error: ${error.message}`);
      throw error;
    })
    .finally(() => { connecting = null; });
  return connecting;
};

export const needsDatabase = async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch {
    res.status(503).json({ message: 'The database cannot be reached right now. Please try again later.' });
  }
};

export default connectDB;
