import express from 'express';
import { requestExport, downloadExport, getExportStatus } from '../controllers/exportController.js';
import { exportLimits, readLimit } from '../middleware/validate.js';

const router = express.Router();

// POST /api/export/request - Request a data export (sends email)
router.post('/request', exportLimits(), requestExport);

// GET /api/export/download/:token - Download the exported CSV
router.get('/download/:token', readLimit(), downloadExport);

// GET /api/export/status/:token - Check if export is still valid
router.get('/status/:token', getExportStatus);

export default router;
