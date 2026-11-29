const db = require('../config/db');

// In-Memory Cache for BI Dashboard (TTL: 5 Minutes)
const dashboardCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

// Helper to generate a consistent cache key
const generateCacheKey = (tenantId, branchId, viewMode, role) => {
    return `dashboard:${tenantId}:${branchId || 'ALL'}:${viewMode}:${role}`;
};

/**
 * BI Intelligence Engine: Get Branch Summary (Revenue, Expenses, Profit, WinRate, Tasks)
 * Handles both "Global Mode" and "Single Branch Mode" with Role restrictions.
 */
// @desc    Get Branch Summary Analytics
// @route   GET /api/dashboard/branch-summary
// @access  Private
exports.getBranchSummary = async (req, res) => {
    const tenant_id = String(req.user.tenant_id);
    const role = req.user.role;
    
    // View Mode parameters from Frontend Query
    let { viewMode = 'SINGLE', targetBranchId = String(req.branchId), timeFilter = 'YTD' } = req.query;

    // --- Role Protection Enforcement ---
    if (role === 'employee') {
        // Employees are strictly locked to their single context branch
        viewMode = 'SINGLE';
        targetBranchId = req.branchId; 
    }

    const cacheKey = generateCacheKey(`${tenant_id}:${timeFilter}`, String(targetBranchId), viewMode, role);
    
    // 1. Check Cache
    const cachedData = dashboardCache.get(cacheKey);
    if (cachedData && cachedData.expiresAt > Date.now()) {
        console.log('[BI-CACHE HIT]', cacheKey);
        return res.json({ status: 'success', data: cachedData.data, cached: true });
    }

    try {
        console.log(`[BI-ENGINE] Running Aggregations | Mode: ${viewMode} | Target: ${targetBranchId} | Time: ${timeFilter}`);
        
        // 0. Fetch Industry Template Context
        const tenantRes = await db.query('SELECT template_name FROM tenants WHERE id::text = $1::text', [tenant_id]);
        const templateName = tenantRes.rows[0]?.template_name;

        // Define filters based on time filter
        const timeFilterLogic = (col) => {
            if (timeFilter === 'THIS_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE)`;
            } else if (timeFilter === 'LAST_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE - INTERVAL '1 month') AND ${col} < date_trunc('month', CURRENT_DATE)`;
            }
            // YTD Default
            return `${col} > NOW() - INTERVAL '1 year'`;
        };

        let queryParams = [tenant_id];
        let branchFilter = '';
        
        if (viewMode === 'SINGLE') {
            branchFilter = `AND branch_id::text = $2::text`;
            queryParams.push(String(targetBranchId));
        } // If ALL, no branch filter, aggregates everything for the tenant

        // --- Execute Optimized Queries ---
        
        // 1. Revenue (Template-Aware Switch) & Cash Collected
        let revenue = 0;
        let cash_collected = 0;
        if (templateName === 'real_estate') {
            const revRes = await db.query(`
                SELECT COALESCE(SUM(amount), 0) as total 
                FROM finance_vouchers 
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND voucher_type = 'receipt'
                AND (COALESCE(status, 'active') != 'cancelled')
                AND ${timeFilterLogic('voucher_date')}
            `, queryParams);
            revenue = parseFloat(revRes.rows[0].total);
            cash_collected = revenue;
        } else {
            const revRes = await db.query(`
                SELECT COALESCE(SUM(total_amount), 0) as total 
                FROM invoices 
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND (status IS NULL OR status != 'cancelled')
                AND ${timeFilterLogic('created_at')}
            `, queryParams);
            revenue = parseFloat(revRes.rows[0].total);

            const cashRes = await db.query(`
                SELECT COALESCE(SUM(amount), 0) as total
                FROM payments
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND (COALESCE(status, 'active') != 'cancelled')
                AND ${timeFilterLogic('payment_date')}
            `, queryParams);
            cash_collected = parseFloat(cashRes.rows[0].total);
        }

        // 2. Expenses
        const expRes = await db.query(`
            SELECT COALESCE(SUM(amount), 0) as total 
            FROM expenses 
            WHERE tenant_id::text = $1::text ${branchFilter}
            AND ${timeFilterLogic('expense_date')}
        `, queryParams);
        const expenses = parseFloat(expRes.rows[0].total);

        // 3. Deals (Win Rate & Total Pipeline)
        const dealsRes = await db.query(`
            SELECT 
                COUNT(*) FILTER (WHERE LOWER(TRIM(pipeline_stage)) IN ('won','closed','closed won','closed_won','closed-won','contracted')) as won_count,
                COUNT(*) as total_count
            FROM deals 
            WHERE tenant_id::text = $1::text ${branchFilter}
            AND ${timeFilterLogic('created_at')}
        `, queryParams);
        
        const wonDeals = parseInt(dealsRes.rows[0].won_count);
        const totalDeals = parseInt(dealsRes.rows[0].total_count);
        const winRate = totalDeals > 0 ? ((wonDeals / totalDeals) * 100).toFixed(1) : 0;

        // 4. Tasks (Completion Rate)
        const tasksRes = await db.query(`
            SELECT 
                COUNT(*) FILTER (WHERE status = 'completed' OR status_id IN (SELECT ts.id FROM task_statuses ts WHERE ts.is_final = true AND ts.tenant_id::text = tasks.tenant_id::text)) as completed_count,
                COUNT(*) as total_count
            FROM tasks
            WHERE tenant_id::text = $1::text ${branchFilter}
            AND ${timeFilterLogic('created_at')}
        `, queryParams);
        
        const completedTasks = parseInt(tasksRes.rows[0].completed_count);
        const totalTasks = parseInt(tasksRes.rows[0].total_count);
        const taskCompletion = totalTasks > 0 ? ((completedTasks / totalTasks) * 100).toFixed(1) : 0;

        // --- BI Insight Engine (Previous Period calculation) ---
        const prevTimeFilterLogic = (col) => {
            if (timeFilter === 'THIS_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE - INTERVAL '1 month') AND ${col} < date_trunc('month', CURRENT_DATE)`;
            } else if (timeFilter === 'LAST_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE - INTERVAL '2 month') AND ${col} < date_trunc('month', CURRENT_DATE - INTERVAL '1 month')`;
            }
            // YTD Previous
            return `${col} > NOW() - INTERVAL '2 year' AND ${col} <= NOW() - INTERVAL '1 year'`;
        };

        let prevRevenue = 0;
        if (templateName === 'real_estate') {
            const prevRevRes = await db.query(`
                SELECT COALESCE(SUM(amount), 0) as total 
                FROM finance_vouchers 
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND voucher_type = 'receipt'
                AND (COALESCE(status, 'active') != 'cancelled')
                AND ${prevTimeFilterLogic('voucher_date')}
            `, queryParams);
            prevRevenue = parseFloat(prevRevRes.rows[0].total);
        } else {
            const prevRevRes = await db.query(`
                SELECT COALESCE(SUM(total_amount), 0) as total
                FROM invoices
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND (status IS NULL OR status != 'cancelled')
                AND ${prevTimeFilterLogic('created_at')}
            `, queryParams);
            prevRevenue = parseFloat(prevRevRes.rows[0].total);
        }

        const prevExpRes = await db.query(`
            SELECT COALESCE(SUM(amount), 0) as total 
            FROM expenses 
            WHERE tenant_id::text = $1::text ${branchFilter} 
            AND ${prevTimeFilterLogic('expense_date')}
        `, queryParams);
        
        const prevExpenses = parseFloat(prevExpRes.rows[0].total);
        const prevProfit = prevRevenue - prevExpenses;

        // -- Current Period Profitability Metrics
        const profit = revenue - expenses;
        const profitMargin = revenue > 0 ? ((profit / revenue) * 100).toFixed(1) : 0;

        // -- Rule Processing
        const insights = [];
        
        // Rule 1: Revenue increased > 15%
        if (prevRevenue > 0) {
            const revGrowth = ((revenue - prevRevenue) / prevRevenue) * 100;
            if (revGrowth > 15) {
                insights.push({ type: 'success', message: `Outstanding! Revenue increased by ${revGrowth.toFixed(1)}% compared to the previous period.` });
            }
        } else if (revenue > 0 && prevRevenue === 0) {
             insights.push({ type: 'success', message: `Outstanding! Revenue jumped to ${revenue.toLocaleString()} EGP from 0 in the previous period.` });
        }

        // Rule 2: Expenses increased > 20%
        if (prevExpenses > 0) {
            const expGrowth = ((expenses - prevExpenses) / prevExpenses) * 100;
            if (expGrowth > 20) {
                insights.push({ type: 'warning', message: `Warning: Expenses surged by ${expGrowth.toFixed(1)}% compared to the previous period.` });
            }
        }

        // Rule 3: Profit decreased
        if (profit < prevProfit) {
            insights.push({ type: 'critical', message: `Critical Alert: Net Profit is lower than the previous period (${profit.toLocaleString()} vs ${prevProfit.toLocaleString()} EGP). Action required.` });
        }

        // --- Industry Specific Analytics (Step 4 Polish) ---
        let industrySpecific = {};

        if (templateName === 'real_estate') {
            // 1. Unit Inventory Status breakdown
            const unitStatsRes = await db.query(`
                SELECT 
                    COUNT(*) as total_units,
                    COUNT(*) FILTER (WHERE status = 'Available') as available,
                    COUNT(*) FILTER (WHERE status = 'Reserved') as reserved,
                    COUNT(*) FILTER (WHERE status = 'Contracted') as contracted,
                    COUNT(*) FILTER (WHERE status = 'Handed Over') as handed_over,
                    COUNT(*) FILTER (WHERE status = 'Under Dispute') as under_dispute,
                    COUNT(*) FILTER (WHERE status IN ('Contracted', 'Handed Over', 'Sold')) as sold
                FROM re_units 
                WHERE tenant_id::text = $1::text ${branchFilter}
            `, queryParams);
            
            // 2. Collection Forecast (Next 30 days) from authoritative re_installments schedule
            const collectionsRes = await db.query(`
                SELECT COALESCE(SUM(amount - paid_amount), 0) as expected
                FROM re_installments
                WHERE tenant_id::text = $1::text ${branchFilter}
                AND (COALESCE(status, 'Pending') != 'Paid')
                AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'
            `, queryParams);

            industrySpecific = {
                template: 'real_estate',
                inventory: {
                    total: parseInt(unitStatsRes.rows[0].total_units || 0),
                    available: parseInt(unitStatsRes.rows[0].available || 0),
                    reserved: parseInt(unitStatsRes.rows[0].reserved || 0),
                    sold: parseInt(unitStatsRes.rows[0].sold || 0)
                },
                collectionForecast: parseFloat(collectionsRes.rows[0].expected || 0)
            };
        }

        const payload = {
            revenue,
            cash_collected,
            expenses,
            profit,
            profitMargin,
            winRate,
            wonDeals,
            totalDeals,
            taskCompletion,
            completedTasks,
            totalTasks,
            viewMode,
            insights,
            industrySpecific,
            branchContext: viewMode === 'SINGLE' ? targetBranchId : 'ALL'
        };

        // 5. Update Cache
        dashboardCache.set(cacheKey, {
            data: payload,
            expiresAt: Date.now() + CACHE_TTL_MS
        });

        res.json({
            status: 'success',
            data: payload,
            cached: false
        });

    } catch (err) {
        console.error('📡 [BI ENGINE ERROR]:', err.message);
        
        // --- GRACEFUL DEGRADATION ---
        // If the database is unreachable or a table is missing, return empty 
        // fallback data instead of a 500 error during stabilization.
        const isTableMissing = err.message.includes('relation') && err.message.includes('does not exist');
        const isTimeout = err.message.includes('timeout') || err.message.includes('terminated');

        if (isTableMissing || isTimeout) {
            console.warn(`⚠️ Dashboard falling back to safe-state due to: ${err.message}`);
            return res.json({ 
                status: 'success', 
                data: {
                    revenue: 0, cash_collected: 0, expenses: 0, profit: 0, profitMargin: 0,
                    winRate: 0, wonDeals: 0, totalDeals: 0,
                    taskCompletion: 0, completedTasks: 0, totalTasks: 0,
                    viewMode, insights: [{ type: 'info', message: 'Metrics are currently being initialized. Please check back in a moment.' }],
                    industrySpecific: {}, branchContext: viewMode === 'SINGLE' ? targetBranchId : 'ALL',
                    partialData: true 
                },
                message: 'Operating in Safe-Mode due to database availability.'
            });
        }

        res.status(500).json({ status: 'error', message: 'Dashboard intelligence platform is currently undergoing maintenance.' });
    }
};

// @desc    Get Branch Comparison & Leaderboard (BI Engine)
// @route   GET /api/dashboard/branch-comparison
// @access  Private (Admin/Manager)
exports.getComparison = async (req, res) => {
    const tenant_id = req.user.tenant_id;
    const { timeFilter = 'YTD' } = req.query;
    
    const cacheKey = `dashboard:comparison:${tenant_id}:${timeFilter}`;

    // 1. Check Cache
    const cachedData = dashboardCache.get(cacheKey);
    if (cachedData && cachedData.expiresAt > Date.now()) {
        console.log('[BI-CACHE HIT] Comparison');
        return res.json({ status: 'success', data: cachedData.data, cached: true });
    }

    try {
        console.log(`[BI-ENGINE] Running Branch Comparison/Leaderboard Query | Time: ${timeFilter}`);
        
        // 0. Fetch Industry Template Context
        const tenantRes = await db.query('SELECT template_name FROM tenants WHERE id::text = $1::text', [tenant_id]);
        const templateName = tenantRes.rows[0]?.template_name;

        // Define filters based on time filter
        const timeFilterLogic = (col) => {
            if (timeFilter === 'THIS_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE)`;
            } else if (timeFilter === 'LAST_MONTH') {
                return `${col} >= date_trunc('month', CURRENT_DATE - INTERVAL '1 month') AND ${col} < date_trunc('month', CURRENT_DATE)`;
            }
            return `${col} > NOW() - INTERVAL '1 year'`;
        };

        const revenueSubquery = templateName === 'real_estate'
            ? `COALESCE((SELECT SUM(amount) FROM finance_vouchers fv WHERE fv.branch_id::text = b.id::text AND fv.tenant_id::text = b.tenant_id::text AND fv.voucher_type = 'receipt' AND (COALESCE(fv.status, 'active') != 'cancelled') AND ${timeFilterLogic('fv.voucher_date')}), 0)`
            : `COALESCE((SELECT SUM(total_amount) FROM invoices inv WHERE inv.branch_id::text = b.id::text AND inv.tenant_id::text = b.tenant_id::text AND (inv.status IS NULL OR inv.status != 'cancelled') AND ${timeFilterLogic('inv.created_at')}), 0)`;

        // CTEs to calculate branch-level aggregations safely
        const query = `
            WITH branch_metrics AS (
                SELECT 
                    b.id as branch_id,
                    b.name as branch_name,
                    ${revenueSubquery} as revenue,
                    COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.branch_id::text = b.id::text AND e.tenant_id::text = b.tenant_id::text AND ${timeFilterLogic('e.expense_date')}), 0) as expenses,
                    
                    COALESCE((SELECT COUNT(*) FROM deals d WHERE d.branch_id::text = b.id::text AND d.tenant_id::text = b.tenant_id::text AND d.pipeline_stage = 'won' AND ${timeFilterLogic('d.created_at')}), 0) as won_deals,
                    COALESCE((SELECT COUNT(*) FROM deals d WHERE d.branch_id::text = b.id::text AND d.tenant_id::text = b.tenant_id::text AND ${timeFilterLogic('d.created_at')}), 0) as total_deals,
                    
                    COALESCE((SELECT COUNT(*) FROM tasks t WHERE t.branch_id::text = b.id::text AND t.tenant_id::text = b.tenant_id::text AND (t.status = 'completed' OR t.status_id IN (SELECT ts.id FROM task_statuses ts WHERE ts.is_final = true AND ts.tenant_id::text = t.tenant_id::text)) AND ${timeFilterLogic('t.created_at')}), 0) as completed_tasks,
                    COALESCE((SELECT COUNT(*) FROM tasks t WHERE t.branch_id::text = b.id::text AND t.tenant_id::text = b.tenant_id::text AND ${timeFilterLogic('t.created_at')}), 0) as total_tasks
                FROM branches b
                WHERE b.tenant_id::text = $1::text
            )
            SELECT 
                branch_id,
                branch_name,
                revenue,
                expenses,
                (revenue - expenses) as profit,
                CASE WHEN total_deals > 0 THEN (won_deals::float / total_deals::float * 100) ELSE 0 END as win_rate,
                CASE WHEN total_tasks > 0 THEN (completed_tasks::float / total_tasks::float * 100) ELSE 0 END as task_completion
            FROM branch_metrics
        `;

        const result = await db.query(query, [tenant_id]);

        // 3. Process Smart Score in Memory
        // Normalize profit so it can be combined reasonably with percentages (WinRate 0-100, Task 0-100)
        let maxProfit = Math.max(...result.rows.map(r => parseFloat(r.profit)), 1);

        const leaderboard = result.rows.map(row => {
            const profit = parseFloat(row.profit);
            const winRate = parseFloat(row.win_rate);
            const taskCompletion = parseFloat(row.task_completion);
            
            // Profit ratio relative to highest performing branch
            const normalizedProfit = maxProfit > 0 ? (profit / maxProfit) * 100 : 0;

            // Score definition: (Profit * 0.6) + (WinRate * 0.2) + (TaskCompletion * 0.2)
            const score = (normalizedProfit * 0.6) + (winRate * 0.2) + (taskCompletion * 0.2);

            return {
                ...row,
                revenue: parseFloat(row.revenue),
                expenses: parseFloat(row.expenses),
                profit,
                winRate: parseFloat(winRate.toFixed(1)),
                taskCompletion: parseFloat(taskCompletion.toFixed(1)),
                score: parseFloat(score.toFixed(2))
            };
        }).sort((a, b) => b.score - a.score); // Order by Score DESC

        dashboardCache.set(cacheKey, {
            data: leaderboard,
            expiresAt: Date.now() + CACHE_TTL_MS
        });

        res.json({ status: 'success', data: leaderboard, cached: false });

    } catch (err) {
        console.error('CRITICAL BI ENGINE COMPARISON ERROR:', err.message);
        res.status(500).json({ status: 'error', message: 'Intelligence Dashboard Comparison failed.' });
    }
};

/**
 * ---------------------------------------------------------------------------
 * REDESIGNED DASHBOARD COCKPIT (Phase 2): Consolidated Tenant Summary
 * ---------------------------------------------------------------------------
 * GET /api/dashboard/summary
 * Strictly tenant-scoped, permission-aware, template-aware.
 */
const dashboardService = require('../services/dashboardService');
const { checkFinancialPermission } = require('../middleware/financialPermission');

exports.getDashboardSummary = async (req, res) => {
    // 1. Strict Tenant Scoping from authenticated user ONLY
    const tenant_id = String(req.user.tenant_id);
    const userId = req.user.id;
    const role = req.user.role;
    const { timeFilter = 'THIS_MONTH' } = req.query;

    try {
        // 2. Identify Tenant Template
        const tenantRes = await db.query('SELECT template_name FROM tenants WHERE id::text = $1::text', [tenant_id]);
        if (tenantRes.rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'Tenant not found.' });
        }
        const templateName = tenantRes.rows[0].template_name || 'general';

        // 3. Module Entitlement Check (Attached by subscriptionGuard or loaded)
        let modules = req.modules;
        if (!modules) {
            // Fallback load subscription if not already populated
            const subRes = await db.query(`
                SELECT p.modules FROM subscriptions s
                JOIN plans p ON s.plan_id = p.id
                WHERE s.tenant_id::text = $1::text
            `, [tenant_id]);
            modules = subRes.rows[0]?.modules || {};
            if (typeof modules === 'string') {
                try { modules = JSON.parse(modules); } catch (e) { modules = {}; }
            }
        }

        const isModuleEnabled = (mod) => {
            if (!mod) return true;
            // Default essential modules to true if legacy without explicit subscription map
            if (!modules || Object.keys(modules).length === 0) return true;
            return modules[mod] === true;
        };

        // 4. Financial Permission Check
        let hasFinanceAccess = false;
        if (role === 'admin') {
            hasFinanceAccess = true;
        } else {
            hasFinanceAccess = await checkFinancialPermission(userId, tenant_id, 'reports.operational', role);
        }

        const hasPurchasingAccess = isModuleEnabled('purchasing');
        const hasInventoryAccess = isModuleEnabled('inventory');
        const hasHrAccess = isModuleEnabled('hr');

        // 5. Execute Template-Specific Aggregations
        if (templateName === 'real_estate') {
            const [
                unitsOverview,
                pipeline,
                expiringReservations,
                contractsAndInstallments,
                collectionsFlow,
                commissionsOverview,
                upcomingHandovers
            ] = await Promise.all([
                dashboardService.getRealEstateUnitsOverview(tenant_id),
                dashboardService.getRealEstatePipeline(tenant_id),
                dashboardService.getRealEstateExpiringReservations(tenant_id),
                dashboardService.getRealEstateContractsAndInstallments(tenant_id),
                dashboardService.getRealEstateCollectionsFlow(tenant_id, hasFinanceAccess),
                dashboardService.getRealEstateCommissionsOverview(tenant_id, hasFinanceAccess, timeFilter),
                dashboardService.getRealEstateUpcomingHandovers(tenant_id)
            ]);

            return res.json({
                status: 'success',
                template: 'real_estate',
                timeFilter,
                modules: {
                    finance: hasFinanceAccess,
                    purchasing: hasPurchasingAccess,
                    inventory: hasInventoryAccess,
                    hr: hasHrAccess
                },
                data: {
                    unitsOverview,
                    pipeline,
                    expiringReservations,
                    contractsAndInstallments,
                    collectionsFlow,
                    commissionsOverview,
                    upcomingHandovers
                }
            });
        } else {
            // General Template
            const [
                financeMetrics,
                pipeline,
                procurement,
                inventory,
                hrMetrics,
                pendingActions
            ] = await Promise.all([
                dashboardService.getGeneralFinanceMetrics(tenant_id, timeFilter, hasFinanceAccess),
                dashboardService.getGeneralPipeline(tenant_id),
                dashboardService.getGeneralProcurementMetrics(tenant_id, hasPurchasingAccess),
                dashboardService.getGeneralInventoryMetrics(tenant_id, hasInventoryAccess),
                dashboardService.getGeneralHrMetrics(tenant_id, hasHrAccess),
                dashboardService.getUserPendingActions(tenant_id, userId, role)
            ]);

            return res.json({
                status: 'success',
                template: 'general',
                timeFilter,
                modules: {
                    finance: hasFinanceAccess,
                    purchasing: hasPurchasingAccess,
                    inventory: hasInventoryAccess,
                    hr: hasHrAccess
                },
                data: {
                    financeMetrics,
                    pipeline,
                    procurement,
                    inventory,
                    hrMetrics,
                    pendingActions
                }
            });
        }
    } catch (err) {
        console.error('[Dashboard Summary Error]:', err.message);
        return res.status(500).json({
            status: 'error',
            message: 'Failed to aggregate dashboard metrics safely.'
        });
    }
};

