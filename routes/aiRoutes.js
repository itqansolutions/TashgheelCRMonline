const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const ctrl = require('../controllers/aiController');

router.use(authMiddleware);

// Tenant-admin only for now (per product decision 2026-12-02).
const adminOnly = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ status: 'error', message: 'AI assistant is available to admins only.' });
    }
    next();
};
router.use(adminOnly);

router.get('/status', ctrl.getStatus);
router.post('/ask', ctrl.ask);
router.get('/alerts', ctrl.getAlerts);
router.get('/digest', ctrl.getDigest);
router.post('/digest/generate', ctrl.generateDigestNow);
router.post('/feedback', ctrl.submitFeedback);

module.exports = router;
