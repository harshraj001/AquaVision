import mongoose from 'mongoose';

let connecting = null;
let problem = null;

// Connects once and keeps the connection. After a failure the next request
// tries again: stopping the whole server would turn every answer into a crash.
const connectDB = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  connecting ??= mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    .then((conn) => {
      problem = null;
      console.log(`MongoDB Connected: ${conn.connection.host}`);
    })
    .catch((error) => {
      problem = error;
      console.error(`Database error: ${error.message}`);
      throw error;
    })
    .finally(() => { connecting = null; });
  return connecting;
};

// The kind of problem in plain words. Never the message itself: it can hold the
// address of the database.
export const databaseStatus = () => {
  if (mongoose.connection.readyState === 1) return 'connected';
  if (!process.env.MONGODB_URI) return 'MONGODB_URI is not set';
  if (!problem) return 'not connected yet';
  const code = problem.code || problem.cause?.code;
  if (code === 'ENOTFOUND' || code === 'ENODATA') return 'the address in MONGODB_URI does not exist';
  if (code === 8000 || code === 18) return 'the user name or password in MONGODB_URI is wrong';
  if (/Parse|InvalidArgument/.test(problem.name)) return 'MONGODB_URI is not a valid address';
  return `not reachable (${problem.name})`;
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
