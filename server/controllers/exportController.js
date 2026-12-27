import Well from '../models/Well.js';
import StateConfig from '../models/StateConfig.js';
import { sendExportEmail } from '../services/emailService.js';
import { makeExportToken, readExportToken } from '../services/exportLink.js';
import { csvCell, isEmail, isName } from '../middleware/validate.js';

// Request data export
export const requestExport = async (req, res) => {
    try {
        const { stateCode, district, name, email } = req.body;

        if (!stateCode || !name || !email) {
            return res.status(400).json({ message: 'State, name, and email are required' });
        }

        if (!isEmail(email)) {
            return res.status(400).json({ message: 'Invalid email format' });
        }

        if (!isName(name)) {
            return res.status(400).json({ message: 'Please enter a name with letters only, up to 80 characters' });
        }

        // Get state config for name
        const stateConfig = await StateConfig.findOne({ stateCode });
        if (!stateConfig) {
            return res.status(404).json({ message: 'State not found' });
        }

        // The district goes into the email and the file name, so it has to be a real one
        if (district && !(await Well.exists({ stateCode, district }))) {
            return res.status(404).json({ message: 'District not found' });
        }

        // Generate download link
        const baseUrl = process.env.BASE_URL || `http://localhost:${process.env.PORT || 5000}`;
        const downloadLink = `${baseUrl}/api/export/download/${makeExportToken({ stateCode, district })}`;

        // Send email
        await sendExportEmail({
            to: email,
            name,
            downloadLink,
            stateName: stateConfig.name,
            districtName: district || null
        });

        res.json({
            message: 'Export request received. Check your email for the download link.',
            success: true
        });

    } catch (error) {
        console.error('Export request error:', error);
        res.status(500).json({ message: 'Failed to process export request. Please try again.' });
    }
};

// Download exported data
export const downloadExport = async (req, res) => {
    try {
        const { token } = req.params;

        const exportRequest = readExportToken(token);
        if (!exportRequest) {
            return res.status(404).json({ message: 'This export link is not valid. Please request a new export.' });
        }

        if (Date.now() > exportRequest.expiresAt) {
            return res.status(410).json({ message: 'Export link has expired. Please request a new export.' });
        }

        // Build query
        const query = { stateCode: exportRequest.stateCode };
        if (exportRequest.district) {
            query.district = exportRequest.district;
        }

        // Fetch wells data
        const wells = await Well.find(query).lean();

        if (wells.length === 0) {
            return res.status(404).json({ message: 'No data found for the specified criteria' });
        }

        // Generate CSV
        const csvRows = [];

        // Header row
        csvRows.push([
            'Well ID',
            'State',
            'District',
            'Block',
            'Latitude',
            'Longitude',
            'Critical Depth (m)',
            'Soil Profile',
            'Reading Dates',
            'Depth Readings (m)'
        ].join(','));

        // Data rows
        for (const well of wells) {
            const readings = well.readings || [];
            const dates = readings.map(r => new Date(r.date).toISOString().split('T')[0]).join('; ');
            const depths = readings.map(r => r.depth).join('; ');
            const soilProfile = (well.soilProfile || []).join(' > ');

            csvRows.push([
                well.wellId,
                exportRequest.stateCode,
                well.district,
                well.block || '',
                well.coordinates?.lat || '',
                well.coordinates?.lng || '',
                well.criticalDepth || 40,
                soilProfile,
                dates,
                depths
            ].map(csvCell).join(','));
        }

        const csvContent = csvRows.join('\n');

        // Set response headers for CSV download
        const filename = exportRequest.district
            ? `aquavision_${exportRequest.stateCode}_${exportRequest.district.replace(/[^A-Za-z0-9-]+/g, '_')}.csv`
            : `aquavision_${exportRequest.stateCode}_all_districts.csv`;

        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(csvContent);

    } catch (error) {
        console.error('Export download error:', error);
        res.status(500).json({ message: 'Failed to generate export' });
    }
};

// Get export status
export const getExportStatus = async (req, res) => {
    const { token } = req.params;
    const exportRequest = readExportToken(token);

    if (!exportRequest) {
        return res.json({ valid: false, message: 'Export not found' });
    }

    if (Date.now() > exportRequest.expiresAt) {
        return res.json({ valid: false, message: 'Export expired' });
    }

    res.json({ valid: true, expiresAt: exportRequest.expiresAt });
};
