const express = require('express');
const router = express.Router();
const controller = require('../controllers/whatsappQrController');
const { authorize } = require('../middleware/roleMiddleware');

// WhatsApp QR linking (unofficial pairing, no Meta APIs).
// Isolated from the Cloud API / Coexistence module: per-user (admin sees all), and only rows
// with connection_type = 'qr_link' are ever read or written here.
router.get('/health', authorize(['admin']), controller.health);
router.get('/accounts', controller.listAccounts);
router.post('/accounts', controller.createAccount);
router.get('/accounts/:id/status', controller.getStatus);
router.post('/accounts/:id/refresh', controller.refreshSession);
router.post('/accounts/:id/unlink', controller.unlink);
router.delete('/accounts/:id', controller.deleteAccount);

module.exports = router;
