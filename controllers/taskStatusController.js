const db = require('../config/db');

// @desc    Get all task statuses
// @route   GET /api/task-statuses
// @access  Private
exports.getStatuses = async (req, res) => {
  const tenant_id = String(req.user.tenant_id);
  
  try {
    const result = await db.query(
      'SELECT * FROM task_statuses WHERE tenant_id::text = $1::text ORDER BY order_index ASC, id ASC',
      [tenant_id]
    );
    if (result.rows.length === 0) {
      // A tenant with no statuses has no kanban columns at all: give it the standard three (copied from the template tenant).
      const client = await db.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`task_statuses:seed:${tenant_id}`]);
        const again = await client.query('SELECT 1 FROM task_statuses WHERE tenant_id::text = $1::text LIMIT 1', [tenant_id]);
        if (again.rows.length === 0) {
          await client.query(
            `INSERT INTO task_statuses (name, can_make_deal, is_final, order_index, color, tenant_id) VALUES
             ('To Do', false, false, 0, '#64748b', $1), ('In Progress', false, false, 1, '#f59e0b', $1), ('Done', true, true, 2, '#10b981', $1)`,
            [tenant_id]
          );
        }
        await client.query('COMMIT');
      } catch (seedErr) {
        await client.query('ROLLBACK').catch(() => {});
        console.warn('[TaskStatuses] default seed skipped:', seedErr.message);
      } finally {
        client.release();
      }
      const seeded = await db.query(
        'SELECT * FROM task_statuses WHERE tenant_id::text = $1::text ORDER BY order_index ASC, id ASC',
        [tenant_id]
      );
      return res.json({ status: 'success', data: seeded.rows });
    }
    res.json({ status: 'success', data: result.rows });
  } catch (err) {
    // Graceful degradation: table may not exist yet (migration pending)
    if (err.message && err.message.includes('relation') && err.message.includes('task_statuses')) {
      console.warn('[TaskStatuses] Table not yet migrated — returning empty list.');
      return res.json({ status: 'success', data: [] });
    }
    console.error('[TaskStatuses GET Error]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Create task status
// @route   POST /api/task-statuses
// @access  Private (Admin/Manager)
exports.createStatus = async (req, res) => {
  const { name, can_make_deal, is_final, order_index, color } = req.body;
  const tenant_id = String(req.user.tenant_id);

  try {
    const result = await db.query(
      `INSERT INTO task_statuses (name, can_make_deal, is_final, order_index, color, tenant_id) 
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [name, can_make_deal || false, is_final || false, order_index || 0, color || '#64748b', tenant_id]
    );
    res.status(201).json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error('[TaskStatuses CREATE Error]', err.message);
    // Handle unique constraint violation
    if (err.code === '23505') {
        return res.status(400).json({ status: 'error', message: 'Status name already exists.' });
    }
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Update task status
// @route   PUT /api/task-statuses/:id
// @access  Private (Admin/Manager)
exports.updateStatus = async (req, res) => {
  const { name, can_make_deal, is_final, order_index, color } = req.body;
  const tenant_id = String(req.user.tenant_id);

  try {
    const result = await db.query(
      `UPDATE task_statuses 
       SET name = $1, can_make_deal = $2, is_final = $3, order_index = $4, color = $5 
       WHERE id = $6 AND tenant_id::text = $7::text RETURNING *`,
      [name, can_make_deal, is_final, order_index, color, req.params.id, tenant_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Status not found' });
    }
    res.json({ status: 'success', data: result.rows[0] });
  } catch (err) {
    console.error('[TaskStatuses UPDATE Error]', err.message);
    if (err.code === '23505') {
        return res.status(400).json({ status: 'error', message: 'Status name already exists.' });
    }
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

// @desc    Delete task status
// @route   DELETE /api/task-statuses/:id
// @access  Private (Admin/Manager)
exports.deleteStatus = async (req, res) => {
  const tenant_id = String(req.user.tenant_id);

  try {
    // Optional: Prevent deletion if tasks are using this status
    const tasksCheck = await db.query('SELECT id FROM tasks WHERE status_id = $1 LIMIT 1', [req.params.id]);
    if (tasksCheck.rows.length > 0) {
        return res.status(400).json({ status: 'error', message: 'Cannot delete status because it is assigned to existing tasks.' });
    }

    const result = await db.query(
        'DELETE FROM task_statuses WHERE id = $1 AND tenant_id::text = $2::text RETURNING *', 
        [req.params.id, tenant_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ status: 'error', message: 'Status not found' });
    }
    res.json({ status: 'success', message: 'Status deleted' });
  } catch (err) {
    console.error('[TaskStatuses DELETE Error]', err.message);
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};
