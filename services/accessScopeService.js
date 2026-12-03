const db = require('../config/db');

/**
 * Centralized Enterprise Access & Scope Service
 * 
 * Rules:
 * - Admin: Unrestricted (all records)
 * - Supervising Department Manager: Own department + all child/descendant departments
 * - Department Manager: Own department records
 * - Employee: Strictly own assigned records (assigned_to = user.id)
 */
class AccessScopeService {
  /**
   * Resolves list of accessible department IDs for a user based on role and hierarchy
   * @param {Object} user 
   * @returns {Promise<number[]|null>} null for admin, array of IDs for manager, empty array for employee
   */
  async getAccessibleDepartmentIds(user) {
    if (!user) return [];
    if (user.role === 'admin') return null; // Unrestricted

    try {
      const tenantId = user.tenant_id;
      const userId = user.id;
      const deptId = user.department_id ? parseInt(user.department_id, 10) : null;

      // Check if user is a manager by role OR assigned as direct manager of any department
      const isManagerRole = (user.role === 'manager' || user.role === 'supervisor');
      
      const managedDeptsRes = await db.query(`
        SELECT id FROM departments 
        WHERE tenant_id::text = $1::text 
          AND (manager_id = $2 OR ($3::boolean = TRUE AND id = $4))
      `, [tenantId, userId, isManagerRole, deptId]);

      if (managedDeptsRes.rows.length === 0) {
        // Regular employee: No department-wide scope, strictly personal
        return [];
      }

      const initialDeptIds = managedDeptsRes.rows.map(r => r.id);

      // Recursive CTE to fetch all child/descendant departments
      const treeRes = await db.query(`
        WITH RECURSIVE dept_tree AS (
          SELECT id, parent_department_id FROM departments 
          WHERE id = ANY($1::int[]) AND tenant_id::text = $2::text
          UNION ALL
          SELECT d.id, d.parent_department_id FROM departments d
          JOIN dept_tree dt ON d.parent_department_id = dt.id
          WHERE d.tenant_id::text = $2::text
        )
        SELECT DISTINCT id FROM dept_tree
      `, [initialDeptIds, tenantId]);

      return treeRes.rows.map(r => r.id);
    } catch (err) {
      console.error('[AccessScopeService.getAccessibleDepartmentIds error]:', err.message);
      return [];
    }
  }

  /**
   * Builds parameterized SQL WHERE predicate for row-level scoping
   * @param {Object} options
   * @param {Object} options.user
   * @param {string} options.tableAlias e.g. 'c' for customers, 'd' for deals
   * @param {string} options.assigneeCol e.g. 'assigned_to', 'assigned_user_id'
   * @param {number} options.paramIndex current parameter index ($1, $2, etc.)
   * @returns {Promise<{ sql: string, params: any[], nextParamIndex: number }>}
   */
  async buildScopePredicate({
    user,
    tableAlias = 'c',
    assigneeCol = 'assigned_to',
    paramIndex = 1,
    teamCol,
    includeUnassigned = false,
    managerCol = null
  }) {
    // Deals carry an optional owning team. Rows owned by a team are visible to
    // that team's members, supervising manager and leader, in addition to the
    // existing assignee/department rules. Customers etc. are unaffected.
    if (teamCol === undefined) {
      teamCol = (assigneeCol === 'assigned_to' && (tableAlias === 'd' || tableAlias === 'deals')) ? 'assigned_team_id' : null;
    }
    // Ali 2026-11-30: a record with no employee and no team is a shared queue item.
    // Callers that show "unassigned" records opt in with includeUnassigned so every
    // user allowed on that screen sees them, while assigned records keep the usual
    // ownership rules. Admin above is already unrestricted.
    const finish = (rawResult) => {
      const result = this._withRecordManager(rawResult, { user, tableAlias, managerCol });
      if (!includeUnassigned) return result;
      const col = tableAlias ? `${tableAlias}.${assigneeCol}` : assigneeCol;
      const teamExpression = teamCol ? (tableAlias ? `${tableAlias}.${teamCol}` : teamCol) : null;
      const unassignedSql = teamExpression
        ? `((${col} IS NULL OR ${col}::text = '') AND ${teamExpression} IS NULL)`
        : `(${col} IS NULL OR ${col}::text = '')`;
      return { sql: `(${result.sql} OR ${unassignedSql})`, params: result.params, nextParamIndex: result.nextParamIndex };
    };

    if (!user || user.role === 'admin') {
      return { sql: '1=1', params: [], nextParamIndex: paramIndex };
    }

    const accessibleDeptIds = await this.getAccessibleDepartmentIds(user);

    if (accessibleDeptIds && accessibleDeptIds.length > 0) {
      // Department Manager / Supervising Dept Manager
      // Can see records assigned to themselves OR assigned to any user in their accessible departments
      const p1 = paramIndex;
      const p2 = paramIndex + 1;
      const p3 = paramIndex + 2;
      const col = tableAlias ? `${tableAlias}.${assigneeCol}` : assigneeCol;

      const sql = `(${col}::text = $${p1}::text OR ${col}::text IN (
        SELECT id::text FROM users 
        WHERE department_id = ANY($${p2}::int[]) 
          AND tenant_id::text = $${p3}::text
      ))`;

      const params = [String(user.id), accessibleDeptIds, String(user.tenant_id)];
      const withMembers = this._withManagedMembers({ sql, params, nextParamIndex: paramIndex + 3 }, { user, tableAlias, assigneeCol });
      return finish(this._withTeam(withMembers, { user, tableAlias, teamCol }));
    }

    // Regular Employee: Strictly own assigned records (+ team members' records for sales-team managers/leaders)
    const p1 = paramIndex;
    const col = tableAlias ? `${tableAlias}.${assigneeCol}` : assigneeCol;
    const sql = `(${col}::text = $${p1}::text)`;
    const params = [String(user.id)];
    const withMembers = this._withManagedMembers({ sql, params, nextParamIndex: paramIndex + 1 }, { user, tableAlias, assigneeCol });
    return finish(this._withTeam(withMembers, { user, tableAlias, teamCol }));
  }

  // Record-manager visibility (Ali 2026-12-03). Opt-in via managerCol (customers/owners only).
  // A record whose manager column holds user M is visible to: M himself, the members of any
  // sales team M manages or leads, and the users inside M's department scope (departments M
  // manages, or his own department when his role is manager/supervisor, plus their sub-departments).
  // Equivalent per-user form: the viewer sees the record when M is the viewer, or M manages/leads a team the
  // viewer belongs to, or M manages / is the manager-role user of the viewer's department or any ancestor.
  _withRecordManager(base, { user, tableAlias, managerCol }) {
    if (!managerCol) return base;
    const col = tableAlias ? `${tableAlias}.${managerCol}` : managerCol;
    const pUser = base.nextParamIndex;
    const pTenant = base.nextParamIndex + 1;
    const pDept = base.nextParamIndex + 2;
    const sql = `(${col} IS NOT NULL AND (
      ${col}::text = $${pUser}::text
      OR ${col}::text IN (
        SELECT st.manager_id::text FROM sales_teams st
        JOIN sales_team_members stm ON stm.team_id = st.id AND stm.tenant_id::text = st.tenant_id::text
        WHERE st.tenant_id::text = $${pTenant}::text AND stm.user_id::text = $${pUser}::text
          AND st.is_active IS NOT FALSE AND stm.is_active IS NOT FALSE AND st.manager_id IS NOT NULL
        UNION
        SELECT st.leader_id::text FROM sales_teams st
        JOIN sales_team_members stm ON stm.team_id = st.id AND stm.tenant_id::text = st.tenant_id::text
        WHERE st.tenant_id::text = $${pTenant}::text AND stm.user_id::text = $${pUser}::text
          AND st.is_active IS NOT FALSE AND stm.is_active IS NOT FALSE AND st.leader_id IS NOT NULL
      )
      OR ${col}::text IN (
        WITH RECURSIVE anc(id, parent_id) AS (
          SELECT d.id, d.parent_department_id FROM departments d
           WHERE d.id = $${pDept}::int AND d.tenant_id::text = $${pTenant}::text
          UNION ALL
          SELECT d.id, d.parent_department_id FROM departments d
            JOIN anc a ON d.id = a.parent_id WHERE d.tenant_id::text = $${pTenant}::text
        )
        SELECT dm.manager_id::text FROM departments dm
         WHERE dm.tenant_id::text = $${pTenant}::text AND dm.id IN (SELECT id FROM anc) AND dm.manager_id IS NOT NULL
        UNION
        SELECT u.id::text FROM users u
         WHERE u.tenant_id::text = $${pTenant}::text AND u.role IN ('manager', 'supervisor')
           AND u.department_id IN (SELECT id FROM anc)
      )
    ))`;
    const deptId = user.department_id ? parseInt(user.department_id, 10) : null;
    return {
      sql: `(${base.sql} OR ${sql})`,
      params: [...base.params, String(user.id), String(user.tenant_id), Number.isInteger(deptId) ? deptId : null],
      nextParamIndex: base.nextParamIndex + 3
    };
  }

  // Sales-team manager/leader visibility: records personally assigned to members of
  // teams the user manages or leads become visible (Ali 2026-11-25: "a team manager
  // sees all his people's work directly"). Applies to every entity using this service.
  _withManagedMembers(base, { user, tableAlias, assigneeCol }) {
    const col = tableAlias ? `${tableAlias}.${assigneeCol}` : assigneeCol;
    const pUser = base.nextParamIndex;
    const pTenant = base.nextParamIndex + 1;
    const memberSql = `${col}::text IN (
      SELECT stm.user_id::text FROM sales_team_members stm
      JOIN sales_teams st ON st.id = stm.team_id AND st.tenant_id::text = stm.tenant_id::text
      WHERE st.tenant_id::text = $${pTenant}::text
        AND st.is_active IS NOT FALSE AND stm.is_active IS NOT FALSE
        AND (st.manager_id::text = $${pUser}::text OR st.leader_id::text = $${pUser}::text)
    )`;
    return {
      sql: `(${base.sql} OR ${memberSql})`,
      params: [...base.params, String(user.id), String(user.tenant_id)],
      nextParamIndex: base.nextParamIndex + 2
    };
  }

  _withTeam(base, { user, tableAlias, teamCol }) {
    if (!teamCol) return base;
    const col = tableAlias ? `${tableAlias}.${teamCol}` : teamCol;
    const pUser = base.nextParamIndex;
    const pTenant = base.nextParamIndex + 1;
    const teamSql = `${col} IN (
      SELECT st.id FROM sales_teams st
      WHERE st.tenant_id::text = $${pTenant}::text
        AND (st.manager_id::text = $${pUser}::text OR st.leader_id::text = $${pUser}::text
             OR EXISTS (SELECT 1 FROM sales_team_members stm
                        WHERE stm.team_id = st.id AND stm.tenant_id::text = $${pTenant}::text
                          AND stm.user_id::text = $${pUser}::text))
    )`;
    return {
      sql: `(${base.sql} OR ${teamSql})`,
      params: [...base.params, String(user.id), String(user.tenant_id)],
      nextParamIndex: base.nextParamIndex + 2
    };
  }
}

module.exports = new AccessScopeService();
