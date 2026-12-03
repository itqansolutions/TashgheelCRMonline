const express = require('express');
const router = express.Router();
const tenantsController = require('../controllers/tenantsController');
const auth = require('../middleware/auth');

// All tenant routes are protected
router.get('/my', auth, tenantsController.getMyTenant); 
router.put('/my', auth, tenantsController.updateTenant);
router.get('/my/customer-visibility', auth, tenantsController.getCustomerVisibility);
router.put('/my/customer-visibility', auth, tenantsController.updateCustomerVisibility);
router.get('/my/owner-phone-privacy', auth, tenantsController.getOwnerPhonePrivacy);
router.put('/my/owner-phone-privacy', auth, tenantsController.updateOwnerPhonePrivacy); 
router.get('/my/costing-method', auth, tenantsController.getCostingMethod);
router.put('/my/costing-method', auth, tenantsController.updateCostingMethod);
router.get('/my/negative-stock', auth, tenantsController.getNegativeStock);
router.put('/my/negative-stock', auth, tenantsController.updateNegativeStock);
router.get('/', auth, tenantsController.getTenants); // Super Admin only check inside controller
router.get('/:id', auth, tenantsController.getTenantById);
router.put('/:id', auth, tenantsController.updateTenant);
router.post('/:id/reset-admin', auth, tenantsController.resetAdminPassword); // Super Admin only check inside controller

module.exports = router;
