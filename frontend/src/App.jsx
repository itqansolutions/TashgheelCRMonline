import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BranchProvider } from './context/BranchContext';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { DataProvider } from './context/DataContext';
import { LanguageProvider } from './context/LanguageContext';
import { Toaster } from 'react-hot-toast';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout/Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Dashboard from './pages/Dashboard';
import MyProfile from './pages/MyProfile';
import Customers from './pages/Customers';
import Products from './pages/Products';
import Deals from './pages/Deals';
import Tasks from './pages/Tasks';
import Invoices from './pages/Finance/Invoices';
import InvoicePreview from './pages/Finance/InvoicePreview';
import QuotationPreview from './pages/Finance/QuotationPreview';
import Files from './pages/Files';
import Reports from './pages/Reports';
import Employees from './pages/Employees';
import Logs from './pages/Logs';
import AIAssistant from './pages/AIAssistant';
import Settings from './pages/Settings';
import CompanySettings from './pages/Settings/CompanySettings';
import SuperAdmin from './pages/SuperAdmin';
import Attendance from './pages/HR/Attendance';
import AttendanceAdmin from './pages/HR/AttendanceAdmin';
import UnitsRegistry from './pages/RealEstate/UnitsRegistry';
import PublicUnitGallery from './pages/RealEstate/PublicUnitGallery';
import MyRequests from './pages/HR/MyRequests';
import ApprovalCenter from './pages/HR/ApprovalCenter';
import PayrollEngine from './pages/HR/PayrollEngine';
import MyPayroll from './pages/HR/MyPayroll';
import ActivityDefinition from './pages/HR/ActivityDefinition';
import ActivityBalance from './pages/HR/ActivityBalance';
import MyActivityBalance from './pages/HR/MyActivityBalance';
import Reservations from './pages/RealEstate/Reservations';
import Contracts from './pages/RealEstate/Contracts';
import Installments from './pages/RealEstate/Installments';
import Commissions from './pages/RealEstate/Commissions';
import Handover from './pages/RealEstate/Handover';
import DealActivityReport from './pages/DealActivityReport';
import Rentals from './pages/RealEstate/Rentals';
import Shifts from './pages/HR/Shifts';
import AttendanceDevices from './pages/HR/AttendanceDevices';
import InventoryControl from './pages/Inventory/InventoryControl';
import AutomationControl from './pages/Automation/AutomationControl';
import RuleBuilder from './pages/Automation/RuleBuilder';
import Pricing from './pages/Pricing/Pricing';
import AdminPlans from './pages/Admin/AdminPlans';
import AdminUpgradeRequests from './pages/Admin/AdminUpgradeRequests';
import Billing from './pages/Billing/Billing';
import PlatformWrapper from './pages/SuperAdmin/PlatformWrapper';
import SecretPortalHUD from './pages/SuperAdmin/SecretPortalHUD';
import RegistrationRequests from './pages/SuperAdmin/RegistrationRequests';


// Contacts Module Pages
import ContactsCustomers from './pages/Contacts/ContactsCustomers';
import ContactsVendors from './pages/Contacts/ContactsVendors';
import ContactsEmployees from './pages/Contacts/ContactsEmployees';

// ERP Suite Pages
import ChartOfAccounts from './pages/ERP/ChartOfAccounts';
import JournalEntries from './pages/ERP/JournalEntries';
import SalesCycle from './pages/ERP/SalesCycle';
import PurchasingCycle from './pages/ERP/PurchasingCycle';
import FinancialReports from './pages/ERP/FinancialReports';
import BankReconciliation from './pages/ERP/BankReconciliation';
import PeriodClosing from './pages/ERP/PeriodClosing';
import Entries from './pages/ERP/Entries';
import Purchases from './pages/Purchases/Purchases';
import PurchaseRequests from './pages/Purchases/PurchaseRequests';
import RFQs from './pages/Purchases/RFQs';
import PurchaseOrders from './pages/Purchases/PurchaseOrders';

// Warehouse & Inventory Pages
import Warehouses from './pages/Inventory/Warehouses';
import WarehouseKeepers from './pages/Inventory/WarehouseKeepers';
import TransactionImpact from './pages/Inventory/TransactionImpact';
import StockBalances from './pages/Inventory/StockBalances';
import ItemCard from './pages/Inventory/ItemCard';

// Sales Suite Pages
import SalesManagement from './pages/Sales/SalesManagement';
import Salesmen from './pages/Sales/Salesmen';
import Target from './pages/Sales/Target';
import SalesOrder from './pages/Sales/SalesOrder';
import Documents from './pages/Sales/Documents';
import PriceTiers from './pages/Sales/PriceTiers';

// Integrations Pages
import EInvoice from './pages/Integrations/EInvoice';
import MetaForms from './pages/Integrations/MetaForms';
import WhatsAppSettings from './pages/Integrations/WhatsAppSettings';
import WhatsAppQrLink from './pages/Integrations/WhatsAppQrLink';
import PropertyFinderSettings from './pages/Integrations/PropertyFinderSettings';
import WhatsAppCampaigns from './pages/Marketing/WhatsAppCampaigns';
import WhatsAppChat from './pages/Marketing/WhatsAppChat';
import WhatsAppChatbots from './pages/Marketing/WhatsAppChatbots';

// Corporate Pages
import CorporateLayout from './pages/Corporate/CorporateLayout';
import CorporateHome from './pages/Corporate/Home';
import ProductRetail from './pages/Corporate/ProductRetail';
import ProductRestaurant from './pages/Corporate/ProductRestaurant';
import BusinessServices from './pages/Corporate/ProductServices';
import DemoAccess from './pages/Corporate/DemoAccess';

// Placeholder components for other modules
const Placeholder = ({ name }) => (
  <div style={{ padding: '24px', backgroundColor: 'white', borderRadius: '12px', border: '1px solid var(--border)' }}>
    <h2 style={{ color: 'var(--primary)', marginBottom: '16px' }}>{name} Module</h2>
    <p>This module is currently under development. Stay tuned for Phase 10!</p>
  </div>
);

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BranchProvider>
          <WorkspaceProvider>
            <DataProvider>
            <Router>
              <Toaster position="top-right" reverseOrder={false} />
              <Routes>
                {/* Public Routes */}
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/pricing" element={<Pricing />} />
                <Route path="/public/units/:unitId/gallery" element={<PublicUnitGallery />} />
                <Route path="/gallery/unit/:unitId" element={<PublicUnitGallery />} />

                {/* Corporate "Sales Machine" Layer */}
                <Route path="/" element={<CorporateLayout />}>
                  <Route index element={<CorporateHome />} />
                  <Route path="retail" element={<ProductRetail />} />
                  <Route path="restaurants" element={<ProductRestaurant />} />
                  <Route path="services" element={<BusinessServices />} />
                  <Route path="solutions" element={<Placeholder name="Solutions" />} />
                  <Route path="about" element={<Placeholder name="About Us" />} />
                  <Route path="portfolio" element={<Placeholder name="Portfolio" />} />
                  <Route path="contact" element={<Placeholder name="Contact" />} />
                  <Route path="demo" element={<DemoAccess />} />
                </Route>

                {/* Protected Dashboard Routes */}
                <Route 
                  path="/" 
                  element={
                    <ProtectedRoute>
                      <Layout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Navigate to="/deals" replace />} />
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="my-profile" element={<MyProfile />} />
                  <Route path="inventory" element={<Navigate to="/inventory/movements" replace />} />
                  <Route path="pricing" element={<Pricing />} />
                  <Route path="billing" element={<Billing />} />
                  <Route path="customers" element={<Customers />} />
                  <Route path="customers/owners" element={<Customers mode="owners" />} />
                  <Route path="customers/keepers" element={<Customers mode="keepers" />} />
                  <Route path="contacts/customers" element={<ContactsCustomers />} />
                  <Route path="contacts/vendors" element={<ContactsVendors />} />
                  <Route path="contacts/employees" element={<ContactsEmployees />} />
                  <Route path="products" element={<Products />} />
                  <Route path="deals" element={<Deals />} />
                  <Route path="deals/:id" element={<Deals />} />
                  <Route path="tasks" element={<Tasks />} />
                  <Route path="activities" element={<Tasks />} />
                  <Route path="units-registry" element={<UnitsRegistry />} />
                  <Route path="re-units" element={<UnitsRegistry />} />
                  {/* Real Estate / Sales standalone workspaces (formerly inner tabs of Deals) */}
                  <Route path="reservations" element={<Reservations />} />
                  <Route path="contracts" element={<Contracts />} />
                  <Route path="installments" element={<Installments />} />
                  <Route path="commissions" element={<Commissions />} />
                  <Route path="handover" element={<Handover />} />
                  <Route path="rentals" element={<Rentals />} />
                  <Route path="finance" element={<Invoices />} />
                  <Route path="quotations" element={<Navigate to="/finance?tab=Quotations" replace />} />
                  <Route path="lead-sources" element={<Navigate to="/integrations/meta-forms" replace />} />
                  <Route path="finance/invoice-preview/:id" element={<InvoicePreview />} />
                  <Route path="finance/quotation-preview/:id" element={<QuotationPreview />} />

                  {/* ERP Core System Routes */}
                  <Route path="erp/accounts" element={<ChartOfAccounts />} />
                  <Route path="erp/journals" element={<JournalEntries />} />
                  <Route path="erp/sales" element={<SalesCycle />} />
                  <Route path="erp/purchasing" element={<PurchasingCycle />} />
                  <Route path="erp/reports" element={<FinancialReports />} />
                  <Route path="erp/banking" element={<BankReconciliation />} />
                  <Route path="erp/closing" element={<PeriodClosing />} />
                  <Route path="erp/entries" element={<Entries />} />
                  <Route path="accounting" element={<Navigate to="/erp/accounts" replace />} />

                  {/* Warehouse & Inventory Sub-Routes */}
                  <Route path="purchases/requests" element={<PurchaseRequests />} />
                  <Route path="purchases/rfqs" element={<RFQs />} />
                  <Route path="purchases/orders" element={<PurchaseOrders />} />
                  <Route path="purchases" element={<Purchases />} />
                  <Route path="inventory/warehouses" element={<Warehouses />} />
                  <Route path="inventory/keepers" element={<Navigate to="/inventory/warehouses" replace />} />
                  <Route path="inventory/transaction-impact" element={<TransactionImpact />} />
                  <Route path="inventory/balances" element={<StockBalances />} />
                  <Route path="inventory/item-card" element={<ItemCard />} />

                  {/* Sales Suite Sub-Routes */}
                  <Route path="sales" element={<Navigate to="/sales/orders" replace />} />
                  <Route
                    path="sales/management"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'supervisor']}>
                        <SalesManagement />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="sales/salesmen" element={<Salesmen />} />
                  <Route path="sales/target" element={<Target />} />
                  <Route path="sales/orders" element={<SalesOrder />} />
                  <Route path="sales/documents" element={<Documents />} />
                  <Route path="sales/price-tiers" element={<PriceTiers />} />

                  {/* Integrations Sub-Routes */}
                  <Route path="integrations" element={<Navigate to="/integrations/einvoice" replace />} />
                  <Route path="integrations/einvoice" element={<EInvoice />} />
                  <Route
                    path="integrations/meta-forms"
                    element={
                      <ProtectedRoute>
                        <MetaForms />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="integrations/whatsapp"
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <WhatsAppSettings />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="integrations/whatsapp-qr"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'user', 'employee']}>
                        <WhatsAppQrLink />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="integrations/property-finder"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <PropertyFinderSettings />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="settings/integrations/property-finder"
                    element={<Navigate to="/integrations/property-finder" replace />}
                  />
                  <Route
                    path="whatsapp-chat"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'user', 'employee']}>
                        <WhatsAppChat />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="marketing/whatsapp-chat"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'user', 'employee']}>
                        <WhatsAppChat />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="integrations/whatsapp-campaigns"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'user']}>
                        <WhatsAppCampaigns />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="marketing/whatsapp-campaigns"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'user']}>
                        <WhatsAppCampaigns />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="marketing/whatsapp-chatbots"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <WhatsAppChatbots />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="integrations/whatsapp-chatbots"
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <WhatsAppChatbots />
                      </ProtectedRoute>
                    }
                  />

                  {/* Personal My Profile Workspaces & Operational Sibling Routes */}
                  <Route path="my-attendance" element={<Attendance />} />
                  <Route path="my-requests" element={<MyRequests />} />
                  <Route 
                    path="approvals" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager', 'supervisor']}>
                        <ApprovalCenter />
                      </ProtectedRoute>
                    } 
                  />
                  <Route path="my-payroll" element={<MyPayroll />} />
                  <Route path="activity-balance" element={<MyActivityBalance />} />
                  
                  {/* Convenient My-Workspace Aliases redirecting directly to canonical workspaces */}
                  <Route path="my-deals" element={<Navigate to="/deals" replace />} />
                  <Route path="my-tasks" element={<Navigate to="/tasks" replace />} />
                  <Route path="my-customers" element={<Navigate to="/customers" replace />} />
                  <Route path="my-units" element={<Navigate to="/units-registry" replace />} />

                  {/* Legacy HR Routes Preserved for Backward Compatibility */}
                  <Route path="employees" element={<Navigate to="/contacts/employees" replace />} />
                  <Route path="attendance" element={<Navigate to="/my-attendance" replace />} />
                  <Route path="hr/my-attendance" element={<Navigate to="/my-attendance" replace />} />
                  <Route path="hr" element={<Navigate to="/hr/dashboard" replace />} />
                  <Route path="hr/my-requests" element={<Navigate to="/my-requests" replace />} />
                  <Route 
                    path="hr/dashboard" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <AttendanceAdmin />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="hr/approvals" 
                    element={<Navigate to="/approvals" replace />}
                  />
                  <Route 
                    path="hr/payroll" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <PayrollEngine />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="hr/activity-definition" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <ActivityDefinition />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="hr/activity-balance" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <ActivityBalance />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="hr/shifts" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <Shifts />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="hr/devices" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <AttendanceDevices />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="inventory/movements" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <InventoryControl />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="automation" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <AutomationControl />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="automation/rules" 
                    element={
                      <ProtectedRoute allowedRoles={['admin', 'manager']}>
                        <RuleBuilder />
                      </ProtectedRoute>
                    } 
                  />
                  <Route path="files" element={<Files />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="reports/deal-activity" element={<DealActivityReport />} />
                  <Route 
                    path="logs" 
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <Logs />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="ai" 
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <AIAssistant />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="settings" 
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <Settings />
                      </ProtectedRoute>
                    } 
                  />
                  <Route 
                    path="settings/company" 
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <CompanySettings />
                      </ProtectedRoute>
                    } 
                  />
                </Route>

                {/* --- SECLUDED PLATFORM OWNER PORTAL (SOP) --- */}
                {/* MOVED OUTSIDE MAIN Layout FOR ISOLATION */}
                <Route path="itqan-crm-hud" element={<PlatformWrapper />}>
                  <Route index element={<SecretPortalHUD />} />
                  <Route path="hub" element={<SuperAdmin />} />
                  <Route path="pricing" element={<AdminPlans />} />
                  <Route path="upgrades" element={<AdminUpgradeRequests />} />
                  <Route path="registrations" element={<RegistrationRequests />} />
                  <Route path="audit" element={<Logs />} />
                </Route>

                {/* Fallback */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Router>
          </DataProvider>
        </WorkspaceProvider>
      </BranchProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

const AppWrapper = () => (
  <LanguageProvider>
    <App />
  </LanguageProvider>
);

export default AppWrapper;
