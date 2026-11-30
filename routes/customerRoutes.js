const express = require('express');
const router = express.Router();
const customersController = require('../controllers/customersController');
const authMiddleware = require('../middleware/auth');

// Apply authMiddleware to all routes in this file
router.use(authMiddleware);

// @route   GET api/customers
// @desc    Get all customers
// @access  Private
router.get('/', customersController.getCustomers);

// @route   GET api/customers/:id
// @desc    Get single customer
// @access  Private
router.get('/:id', customersController.getCustomerById);
router.get('/:id/360', customersController.getCustomer360);
router.get('/:id/statement', customersController.getCustomerStatement);

const { authorize } = require('../middleware/roleMiddleware');

// @route   POST api/customers/bulk-assign
// @desc    Bulk assign leads/customers
// @access  Private (Admin, Manager, Supervisor)
router.post('/bulk-assign', authorize(['admin', 'manager', 'supervisor']), customersController.bulkAssignLeads);

// @route   POST api/customers/bulk-import
// @desc    Bulk import customers from the Excel template
// @access  Private
router.post('/bulk-import', customersController.bulkImportCustomers);

// @route   POST api/customers
// @desc    Create customer
// @access  Private
router.post('/', customersController.createCustomer);

// Mark an existing customer as also an owner (no duplicate record)
router.post('/:id/make-owner', customersController.makeOwner);

// @route   PUT api/customers/:id
// @desc    Update customer
// @access  Private
router.put('/:id', customersController.updateCustomer);

// @route   DELETE api/customers/:id
// @desc    Delete customer
// @access  Private
router.delete('/:id', customersController.deleteCustomer);

module.exports = router;
