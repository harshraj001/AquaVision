import express from 'express';
import { getAllStates, getStateConfig, getStateWells } from '../controllers/stateController.js';
import { readLimit } from '../middleware/validate.js';

const router = express.Router();
router.use(readLimit());

// Get all states
router.get('/', getAllStates);

// Get single state config with districts
router.get('/:stateCode', getStateConfig);

// Get wells for a state
router.get('/:stateCode/wells', getStateWells);

export default router;
