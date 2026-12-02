const db = require('../config/db');
const accessScopeService = require('../services/accessScopeService');
const notificationService = require('../services/notificationService');
const { logCreate, logUpdate, logDelete } = require('../services/loggerService');
const { logActivity } = require('../utils/activityLogger');


// ---- Multiple linked records (task_links, migration 036). Degrades to the single
// parent_type/parent_id link if the table is not there yet.
const LINK_TYPES = ['customer', 'deal', 'unit'];
const normalizeLinks = (body) => {
  const out = [];
  const seen = new Set();
  const push = (type, id) => {
    if (!type || id === undefined || id === null || String(id).trim() === '') return;
    const t = String(type).toLowerCase();
    if (!LINK_TYPES.includes(t)) return;
    const k = t + ':' + String(id);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ type: t, id: String(id) });
  };
  if (Array.isArray(body.links)) body.links.forEach(l => l && push(l.type, l.id));
  else push(body.parent_type, body.parent_id);
  return out.slice(0, 50);
};
const saveLinks = async (client, taskId, tenantId, links) => {
  try {
    await client.query('SAVEPOINT task_links_sp');
    await client.query('DELETE FROM task_links WHERE task_id = $1', [taskId]);
    for (const l of links) {
      await client.query('INSERT INTO task_links (task_id, link_type, link_id, tenant_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [taskId, l.type, l.id, tenantId]);
    }
    await client.query('RELEASE SAVEPOINT task_links_sp');
  } catch (e) {
    await client.query('ROLLBACK TO SAVEPOINT task_links_sp').catch(() => {});
    console.warn('[Tasks] task_links not saved (table missing?):', e.message);
  }
};
const withLinks = async (rows, tenantId) => {
  const ids = rows.map(r => r.id);
  let byTask = {};
  if (ids.length) {
    try {
      const r = await db.query('SELECT task_id, link_type, link_id FROM task_links WHERE task_id = ANY($1::int[]) AND tenant_id::text = $2::text', [ids, String(tenantId)]);
      r.rows.forEach(x => { (byTask[x.task_id] = byTask[x.task_id] || []).push({ type: x.link_type, id: x.link_id }); });
    } catch (e) { byTask = {}; }
  }
  rows.forEach(t => {
    let l = byTask[t.id];
    if (!l || !l.length) l = (t.parent_type && t.parent_id) ? [{ type: t.parent_type, id: String(t.parent_id) }] : [];
    t.links = l;
  });
  return rows;
};


// ---- Visibility / permission helpers ----
// Tasks of "my people": sales-team members of teams I manage or lead (department scope is handled separately).
const TEAM_SCOPE_SQL = (userParam) => `t.assigned_to IN (
  SELECT m.user_id FROM sales_team_members m
  JOIN sales_teams st ON st.id = m.team_id AND st.tenant_id::text = m.tenant_id::text
  WHERE m.tenant_id::text = $1::text AND (st.manager_id = ${userParam} OR st.leader_id = ${userParam}))`;

// Owner of a task = the person in charge (assigned_to); an unassigned task is owned by its creator.
const taskOwnerId = (t) => (t.assigned_to != null && t.assigned_to !== '' ? t.assigned_to : t.created_by);
// Edit: the task owner only (admin keeps full control). Delete: the creator only (admin keeps full control). View: everyone who can see it.
const canEditTask = (t, user) => user.role === 'admin' || String(taskOwnerId(t)) === String(user.id);
const canDeleteTask = (t, user) => user.role === 'admin' || String(t.created_by) === String(user.id);

// Tasks saved without a status used to be invisible on the kanban (no column matched). Show them in the tenant's first status.
const applyDefaultStatus = async (rows, tenantId) => {
  if (!rows.some((r) => r.status_id == null)) return rows;
  try {
    const first = await db.query(
      `SELECT id, name, color, can_make_deal FROM task_statuses WHERE tenant_id::text = $1::text ORDER BY order_index ASC, id ASC LIMIT 1`,
      [String(tenantId)]
    );
    const f = first.rows[0];
    if (f) {
      rows.forEach((r) => {
        if (r.status_id == null) { r.status_id = f.id; r.status_name = f.name; r.status_color = f.color; r.can_make_deal = f.can_make_deal; }
      });
    }
  } catch (e) { /* statuses table missing: leave as is */ }
  return rows;
};
const withPermissions = (rows, user) => {
  rows.forEach((r) => { r.can_edit = canEditTask(r, user); r.can_delete = canDeleteTask(r, user); });
  return rows;
};

// @desc    Get all tasks
// @route   GET /api/tasks
// @access  Private
exports.getTasks = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const userId = req.user.id;
    const userRole = req.user.role;
    const branch_id = req.branchId || req.user?.branch_id;

    let query = `
      SELECT t.*, 
             ts.name as status_name,
             ts.can_make_deal,
             ts.color as status_color,
             u1.name as in_charge_name, 
             u2.name as director_name, 
             u3.name as creator_name,
             COALESCE((
               SELECT json_agg(json_build_object('user_id', tf.user_id, 'name', u.name))
               FROM task_followers tf
               JOIN users u ON tf.user_id = u.id
               WHERE tf.task_id = t.id
             ), '[]'::json) as followers
      FROM tasks t
      LEFT JOIN users u1 ON t.assigned_to = u1.id
      LEFT JOIN users u2 ON t.director_id = u2.id
      LEFT JOIN users u3 ON t.created_by = u3.id
      LEFT JOIN task_statuses ts ON t.status_id = ts.id
      WHERE t.tenant_id::text = $1::text AND t.branch_id::text = $2::text
    `;

    // Fallback query (no task_statuses join) used if table doesn't exist yet
    let fallbackQuery = `
      SELECT t.*,
             NULL as status_name,
             false as can_make_deal,
             NULL as status_color,
             u1.name as in_charge_name, 
             u2.name as director_name, 
             u3.name as creator_name,
             COALESCE((
               SELECT json_agg(json_build_object('user_id', tf.user_id, 'name', u.name))
               FROM task_followers tf
               JOIN users u ON tf.user_id = u.id
               WHERE tf.task_id = t.id
             ), '[]'::json) as followers
      FROM tasks t
      LEFT JOIN users u1 ON t.assigned_to = u1.id
      LEFT JOIN users u2 ON t.director_id = u2.id
      LEFT JOIN users u3 ON t.created_by = u3.id
      WHERE t.tenant_id::text = $1::text AND t.branch_id::text = $2::text
    `;

    const queryParams = [tenant_id, branch_id];

    if (userRole === 'admin') {
      // Admin sees ALL tasks in the tenant/branch - no extra filter needed
    } else if (userRole === 'manager' || userRole === 'supervisor') {
      const accessibleDeptIds = await accessScopeService.getAccessibleDepartmentIds(req.user);
      queryParams.push(userId); // $3
      let deptFilter = '';
      if (accessibleDeptIds && accessibleDeptIds.length > 0) {
        queryParams.push(accessibleDeptIds); // $4
        deptFilter = `OR t.assigned_to IN (SELECT id FROM users WHERE department_id = ANY($4::int[]) AND tenant_id::text = $1::text)`;
      }
      const managerFilter = ` 
        AND (t.assigned_to = $3 
             OR t.director_id = $3 
             OR t.created_by = $3
             ${deptFilter}
             OR ${TEAM_SCOPE_SQL('$3')}
             OR EXISTS (SELECT 1 FROM task_followers tf WHERE tf.task_id = t.id AND tf.user_id = $3))
      `;
      query += managerFilter;
      fallbackQuery += managerFilter;
    } else {
      queryParams.push(userId); // $3
      const employeeFilter = ` 
        AND (t.assigned_to = $3 
             OR t.director_id = $3 
             OR t.created_by = $3
             OR ${TEAM_SCOPE_SQL('$3')}
             OR EXISTS (SELECT 1 FROM task_followers tf WHERE tf.task_id = t.id AND tf.user_id = $3))
      `;
      query += employeeFilter;
      fallbackQuery += employeeFilter;
    }

    query += ` ORDER BY t.due_date ASC NULLS LAST`;
    fallbackQuery += ` ORDER BY t.due_date ASC NULLS LAST`;

    let result;
    try {
      result = await db.query(query, queryParams);
    } catch (joinErr) {
      // task_statuses table not migrated yet — degrade gracefully
      if (joinErr.message && joinErr.message.includes('task_statuses')) {
        console.warn('[Tasks] task_statuses not yet migrated, using fallback query.');
        result = await db.query(fallbackQuery, queryParams);
      } else {
        throw joinErr; // re-throw unrelated errors
      }
    }

    res.json({ status: 'success', data: withPermissions(await applyDefaultStatus(await withLinks(result.rows, tenant_id), tenant_id), req.user) });
  } catch (err) {
    console.error('getTasks Error:', err.message);
    res.status(500).json({ status: 'error', message: 'Server error retrieving tasks' });
  }
};


// @desc    Get single task
// @route   GET /api/tasks/:id
// @access  Private
exports.getTaskById = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const result = await db.query(`
      SELECT t.*, 
             ts.name as status_name,
             ts.can_make_deal,
             ts.color as status_color,
             u1.name as in_charge_name, 
             u2.name as director_name, 
             u3.name as creator_name,
             COALESCE((
               SELECT json_agg(json_build_object('user_id', tf.user_id, 'name', u.name))
               FROM task_followers tf
               JOIN users u ON tf.user_id = u.id
               WHERE tf.task_id = t.id
             ), '[]'::json) as followers
      FROM tasks t
      LEFT JOIN users u1 ON t.assigned_to = u1.id
      LEFT JOIN users u2 ON t.director_id = u2.id
      LEFT JOIN users u3 ON t.created_by = u3.id
      LEFT JOIN task_statuses ts ON t.status_id = ts.id
      WHERE t.id = $1 AND t.tenant_id::text = $2::text AND t.branch_id::text = $3::text
    `, [req.params.id, tenant_id, req.branchId || req.user?.branch_id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Task not found or unauthorized' });
    }

    res.json({ status: 'success', data: withPermissions(await applyDefaultStatus(await withLinks([result.rows[0]], tenant_id), tenant_id), req.user)[0] });
  } catch (err) {
    console.error('getTaskById Error:', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Create task
// @route   POST /api/tasks
// @access  Private
exports.createTask = async (req, res) => {
  const { title, description, priority, status, status_id, assigned_to, director_id, follower_ids, parent_type, parent_id, due_date } = req.body;
  const tenant_id = req.user.tenant_id;
  const branch_id = req.branchId || req.user?.branch_id;
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    if (assigned_to || director_id) {
      const ids = [assigned_to, director_id].filter(Boolean).map(String);
      const own = await client.query('SELECT id FROM users WHERE id::text = ANY($1::text[]) AND tenant_id::text = $2::text', [ids, String(tenant_id)]);
      if (own.rows.length !== new Set(ids).size) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: 'Assignee must be a user in your company' });
      }
    }
    
    let effectiveStatusId = status_id || null;
    if (!effectiveStatusId) {
      const fs = await client.query(`SELECT id FROM task_statuses WHERE tenant_id::text = $1::text ORDER BY order_index ASC, id ASC LIMIT 1`, [String(tenant_id)]).catch(() => ({ rows: [] }));
      effectiveStatusId = fs.rows[0] ? fs.rows[0].id : null;
    }
    const result = await client.query(
      'INSERT INTO tasks (title, description, priority, status, status_id, assigned_to, director_id, created_by, parent_type, parent_id, due_date, tenant_id, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *',
      [title, description, priority || 'medium', status || 'todo', effectiveStatusId, assigned_to || null, director_id || null, req.user.id, null, null, due_date || null, tenant_id, branch_id]
    );

    const taskId = result.rows[0].id;
    const newLinks = normalizeLinks(req.body);
    if (newLinks.length) {
      await client.query('UPDATE tasks SET parent_type=$1, parent_id=$2 WHERE id=$3', [newLinks[0].type, newLinks[0].id, taskId]);
      await saveLinks(client, taskId, tenant_id, newLinks);
    }

    if (follower_ids && Array.isArray(follower_ids)) {
      for (const userId of follower_ids) {
        await client.query('INSERT INTO task_followers (task_id, user_id) VALUES ($1, $2)', [taskId, userId]);
      }
    }

    let taskAssignedEvent = null;
    if (assigned_to && String(assigned_to) !== String(req.user.id)) {
      const DomainEvent = require('../src/infrastructure/events/DomainEvent');
      const outboxService = require('../src/infrastructure/events/OutboxService');
      taskAssignedEvent = new DomainEvent({
        eventName: 'task.assigned',
        tenantId: tenant_id,
        branchId: branch_id,
        aggregateType: 'Task',
        aggregateId: taskId,
        payload: {
          taskId,
          taskTitle: title,
          dueDate: due_date || null,
          priority: priority || 'medium',
          assignedTo: assigned_to,
          assignedByUserId: req.user.id,
          assignedByName: req.user.name,
          assignedAt: result.rows[0].created_at || new Date().toISOString()
        },
        actorId: req.user.id
      });

      // Stage atomically in outbox inside same database transaction
      await outboxService.stageEvent(client, taskAssignedEvent);
    }

    await client.query('COMMIT');

    // Trigger Notification for Assignee
    if (taskAssignedEvent) {
      notificationService.notify({
        user_id: assigned_to,
        tenant_id: tenant_id,
        branch_id: branch_id,
        type: 'info',
        title: 'New Task Assigned',
        message: `You have been assigned a new task: ${title}`,
        link: '/tasks'
      });

      // Emit Domain Event: task.assigned (Messaging & Notification Layer)
      try {
        const { eventBus } = require('../src/infrastructure/events/LocalEventBus');
        await eventBus.publish(taskAssignedEvent);
        await db.query(`UPDATE outbox_events SET status = 'published', processed_at = CURRENT_TIMESTAMP WHERE id = $1`, [taskAssignedEvent.id]).catch(() => {});
      } catch (eventErr) {
        console.warn('⚠️ [task.assigned] Immediate publish failed; Outbox poller will retry automatically:', eventErr.message);
      }
    }

    // Audit Logging
    logCreate(req, 'Task', result.rows[0].id, result.rows[0]);

    // Activity Timeline Logging
    await logActivity(tenant_id, req.user, 'task', taskId, 'created', { 
        title: { to: title } 
    });

    res.status(201).json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('createTask Error:', err.message);
    res.status(500).json({ status: 'error', message: 'Server error creating task' });
  } finally {
    client.release();
  }
};

// @desc    Update task
// @route   PUT /api/tasks/:id
// @access  Private
exports.updateTask = async (req, res) => {
  const { title, description, priority, status, status_id, assigned_to, director_id, follower_ids, parent_type, parent_id, due_date } = req.body;
  const tenant_id = req.user.tenant_id;
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    // Verify task belongs to tenant and branch, and fetch ownership columns
    const branch_id = req.branchId || req.user?.branch_id;

    const verifyResult = await client.query(
      'SELECT id, status_id, assigned_to, created_by, director_id FROM tasks WHERE id = $1 AND tenant_id::text = $2::text AND branch_id::text = $3::text FOR UPDATE',
      [req.params.id, tenant_id, branch_id]
    );
    if (verifyResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: 'Task not found or unauthorized' });
    }

    const taskRow = verifyResult.rows[0];
    const userId = req.user.id;
    const userRole = req.user.role;

    // RBAC: only the task owner (person in charge; creator if unassigned) or an admin can edit.
    const canUpdate = canEditTask(taskRow, req.user);

    if (!canUpdate) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: 'Unauthorized: only the task owner can edit this task' });
    }

    // PUT is also used by the status picker with only status_id. Only write
    // supplied fields so partial updates cannot clear task data or followers.

    if ((req.body.assigned_to || req.body.director_id)) {
      const ids = [req.body.assigned_to, req.body.director_id].filter(Boolean).map(String);
      const own = await client.query('SELECT id FROM users WHERE id::text = ANY($1::text[]) AND tenant_id::text = $2::text', [ids, String(tenant_id)]);
      if (own.rows.length !== new Set(ids).size) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: 'Assignee must be a user in your company' });
      }
    }

    const taskFields = ['title', 'description', 'priority', 'status', 'status_id',
      'assigned_to', 'director_id', ...(Array.isArray(req.body.links) ? [] : ['parent_type', 'parent_id']), 'due_date'];
    const nullableIds = new Set(['status_id', 'assigned_to', 'director_id', 'due_date']);
    const suppliedFields = taskFields.filter(field => Object.prototype.hasOwnProperty.call(req.body, field));
    const values = suppliedFields.map(field => nullableIds.has(field) ? (req.body[field] || null) : req.body[field]);
    const assignments = suppliedFields.map((field, index) => `${field} = $${index + 1}`);
    assignments.push('updated_at = CURRENT_TIMESTAMP');
    const offset = values.length;
    const result = await client.query(
      `UPDATE tasks SET ${assignments.join(', ')} WHERE id = $${offset + 1} AND tenant_id::text = $${offset + 2}::text AND branch_id::text = $${offset + 3}::text RETURNING *`,
      [...values, req.params.id, tenant_id, branch_id]
    );

    if (Array.isArray(req.body.links)) {
      const upLinks = normalizeLinks(req.body);
      await client.query('UPDATE tasks SET parent_type=$1, parent_id=$2 WHERE id=$3', [upLinks[0] ? upLinks[0].type : null, upLinks[0] ? upLinks[0].id : null, req.params.id]);
      await saveLinks(client, req.params.id, tenant_id, upLinks);
    }

    // An omitted follower list means unchanged; an explicit [] clears it.
    if (Array.isArray(follower_ids)) {
      await client.query('DELETE FROM task_followers WHERE task_id = $1', [req.params.id]);
      for (const followerId of follower_ids) {
        await client.query('INSERT INTO task_followers (task_id, user_id) VALUES ($1, $2)', [req.params.id, followerId]);
      }
    }

    const isReassigned = assigned_to && String(assigned_to) !== String(verifyResult.rows[0].assigned_to);
    let taskReassignedEvent = null;
    if (isReassigned && String(assigned_to) !== String(req.user.id)) {
      const DomainEvent = require('../src/infrastructure/events/DomainEvent');
      const outboxService = require('../src/infrastructure/events/OutboxService');
      taskReassignedEvent = new DomainEvent({
        eventName: 'task.assigned',
        tenantId: tenant_id,
        branchId: branch_id,
        aggregateType: 'Task',
        aggregateId: req.params.id,
        payload: {
          taskId: req.params.id,
          taskTitle: result.rows[0].title,
          dueDate: result.rows[0].due_date || null,
          priority: result.rows[0].priority || 'medium',
          assignedTo: assigned_to,
          previousAssignedTo: verifyResult.rows[0].assigned_to,
          assignedByUserId: req.user.id,
          assignedByName: req.user.name,
          assignedAt: result.rows[0].updated_at || new Date().toISOString()
        },
        actorId: req.user.id
      });

      // Stage atomically in outbox inside same database transaction
      await outboxService.stageEvent(client, taskReassignedEvent);
    }

    await client.query('COMMIT');

    // Trigger Notification if task was reassigned to another user
    if (taskReassignedEvent) {
      notificationService.notifyAssignment({
        tenantId: tenant_id,
        branchId: branch_id,
        recipientUserId: assigned_to,
        assignedByUserId: req.user.id,
        assignedByName: req.user.name,
        entityType: 'Task',
        entityName: result.rows[0].title,
        link: '/tasks'
      }).catch(e => console.warn('[Task Reassignment Notification Warning]:', e.message));

      // Emit Domain Event: task.assigned (Messaging & Notification Layer)
      try {
        const { eventBus } = require('../src/infrastructure/events/LocalEventBus');
        await eventBus.publish(taskReassignedEvent);
        await db.query(`UPDATE outbox_events SET status = 'published', processed_at = CURRENT_TIMESTAMP WHERE id = $1`, [taskReassignedEvent.id]).catch(() => {});
      } catch (eventErr) {
        console.warn('⚠️ [task.assigned] Immediate publish failed; Outbox poller will retry automatically:', eventErr.message);
      }
    }

    // Detect status change for specific activity logging
    if (req.body.status_id && req.body.status_id !== verifyResult.rows[0].status_id) {
        await logActivity(tenant_id, req.user, 'task', req.params.id, 'status_changed', { 
            status_id: { from: verifyResult.rows[0].status_id, to: req.body.status_id },
            status: { to: req.body.status }
        });
    } else {
        await logActivity(tenant_id, req.user, 'task', req.params.id, 'updated', { 
            fields_updated: { to: Object.keys(req.body) } 
        });
    }

    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('updateTask Error:', err.message);
    res.status(500).json({ status: 'error', message: 'Server error updating task' });
  } finally {
    client.release();
  }
};

// @desc    Delete task
// @route   DELETE /api/tasks/:id
// @access  Private
exports.deleteTask = async (req, res) => {
  const tenant_id = req.user.tenant_id;
  try {
    const branch_id = req.branchId || req.user?.branch_id;
    const taskRes = await db.query(
      'SELECT id, title, assigned_to, created_by, director_id FROM tasks WHERE id = $1 AND tenant_id::text = $2::text AND branch_id::text = $3::text',
      [req.params.id, tenant_id, branch_id]
    );
    if (taskRes.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Task not found or unauthorized' });
    }

    const taskRow = taskRes.rows[0];
    const userId = req.user.id;
    const userRole = req.user.role;

    // RBAC: only the task creator (or an admin) can delete.
    const canDelete = canDeleteTask(taskRow, req.user);

    if (!canDelete) {
      return res.status(403).json({ status: 'error', message: 'Unauthorized: only the task creator can delete this task' });
    }

    const result = await db.query('DELETE FROM tasks WHERE id = $1 AND tenant_id::text = $2::text AND branch_id::text = $3::text RETURNING *', [req.params.id, tenant_id, branch_id]);
    res.json({ status: 'success', message: 'Task deleted' });
  } catch (err) {
    console.error('deleteTask Error:', err.message);
    res.status(500).json({ status: 'error', message: 'Server error deleting task' });
  }
};

exports._perm = { canEditTask, canDeleteTask, taskOwnerId, applyDefaultStatus };
