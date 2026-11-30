-- Owners screen became its own per-user permission ('/customers/owners').
-- Before, it followed '/customers'. Keep today's access: grant it to every user who
-- already has the customers screen. Additive, idempotent. Admin role needs no row.
INSERT INTO user_access (user_id, page_path, can_access)
SELECT DISTINCT user_id, '/customers/owners', true
  FROM user_access
 WHERE can_access = true AND page_path IN ('/customers', '/contacts/customers')
ON CONFLICT (user_id, page_path) DO NOTHING;
