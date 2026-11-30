const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

/**
 * PRODUCTION-GRADE Secure Uploads Middleware
 * Enforces authentication, path traversal defense, and strict tenant isolation
 * for all static file access under /uploads.
 * 
 * - Token accepted via Authorization header or ?token= query parameter
 * - Never logs or exposes token strings
 * - Path traversal defense using path normalization and prefix verification
 * - Enforces tenant boundaries for WhatsApp media and general attachments
 * - Preserves public availability for tenant branding logos
 */
function secureUploads(uploadsDir) {
  const resolvedUploadsDir = path.resolve(uploadsDir);

  return async (req, res, next) => {
    try {
      // 1. Path Traversal & Sanitization Defense
      let decodedPath;
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch (e) {
        return res.status(400).json({ status: 'error', message: 'Invalid file path encoding.' });
      }

      // Check for null bytes
      if (decodedPath.indexOf('\0') !== -1) {
        return res.status(400).json({ status: 'error', message: 'Invalid file path.' });
      }

      // Check for path traversal sequences
      if (decodedPath.includes('..')) {
        return res.status(403).json({ status: 'error', message: 'Access denied: Path traversal detected.' });
      }

      // Normalize and resolve path
      let cleanRelativePath = decodedPath.replace(/^[/\\]+/, '');
      while (cleanRelativePath.toLowerCase().startsWith('uploads/') || cleanRelativePath.toLowerCase().startsWith('uploads\\')) {
        cleanRelativePath = cleanRelativePath.replace(/^uploads[/\\]+/i, '');
      }

      let filePath = path.resolve(resolvedUploadsDir, cleanRelativePath);

      // Verify the resolved path is strictly within uploadsDir
      if (!filePath.startsWith(resolvedUploadsDir + path.sep) && filePath !== resolvedUploadsDir) {
        return res.status(403).json({ status: 'error', message: 'Access denied: Path traversal detected.' });
      }

      // 2. Check File Existence (with fallback to database lookup if filename only or moved)
      let attachmentRecord = null;
      const requestedFilename = path.basename(filePath);

      // Check deal access before any disk reconstruction, inline fallback or image exception.
      const earlyLookup = await db.query(
        'SELECT tenant_id, file_path, linked_type, linked_id, mime_type, file_data FROM attachments WHERE filename = $1 OR file_path LIKE $2 LIMIT 1',
        [requestedFilename, `%${requestedFilename}`]
      );
      attachmentRecord = earlyLookup.rows[0] || null;
      // Only explicitly linked tenant branding is anonymous. Private images and
      // inline fallback bytes obey authentication and tenant checks before any I/O.
      if (String(attachmentRecord?.linked_type || '').toLowerCase() !== 'tenant') {
        const header = req.headers['authorization'];
        const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : req.query?.token;
        if (!token) return res.status(401).json({status:'error',message:'Authentication required to access this file.'});
        let user;
        try { const decoded = jwt.verify(String(token), process.env.JWT_SECRET); user = decoded.user || decoded; }
        catch (_) { return res.status(401).json({status:'error',message:'Invalid or expired authorization token.'}); }
        if (!user.tenant_id) return res.status(403).json({status:'error',message:'Access denied.'});
        const parts = cleanRelativePath.split(/[\\/]+/);
        const pathTenant = parts[0] === 'whatsapp' && parts.length >= 3 ? parts[1] : parts.length >= 2 && parts[0] !== 'common' ? parts[0] : null;
        for (const tenant of [attachmentRecord?.tenant_id, pathTenant]) {
          if (tenant && String(tenant).toLowerCase() !== String(user.tenant_id).toLowerCase()) return res.status(403).json({status:'error',message:'Access denied: File belongs to another organization.'});
        }
      }
      if (String(attachmentRecord?.linked_type || '').toLowerCase() === 'deal') {
        const header = req.headers['authorization'];
        const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : req.query?.token;
        if (!token) return res.status(401).json({status:'error',message:'Authentication required to access this file.'});
        let user;
        try { const decoded = jwt.verify(String(token), process.env.JWT_SECRET); user = decoded.user || decoded; }
        catch (_) { return res.status(401).json({status:'error',message:'Invalid or expired authorization token.'}); }
        if (!user.tenant_id || String(user.tenant_id).toLowerCase() !== String(attachmentRecord.tenant_id).toLowerCase()) {
          return res.status(403).json({status:'error',message:'Access denied.'});
        }
        const {checkDealPermission} = require('./dealPermission');
        if (!(await checkDealPermission(user.id,user.tenant_id,'deal.view',user.role))) {
          return res.status(403).json({status:'error',code:'PERMISSION_DENIED',message:'Access denied.'});
        }
        const scope = await require('../services/accessScopeService').buildScopePredicate({user,tableAlias:'deals',assigneeCol:'assigned_to',paramIndex:3, includeUnassigned: true});
        const params = [attachmentRecord.linked_id,user.tenant_id];
        let where = 'id::text = $1::text AND tenant_id::text = $2::text';
        if (scope.sql && scope.sql !== '1=1') { where += ` AND ${scope.sql}`; params.push(...scope.params); }
        const deal = await db.query(`SELECT id FROM deals WHERE ${where}`,params);
        if (!deal.rows.length) return res.status(404).json({status:'error',message:'File not found.'});
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        try {
          const attachLookup = await db.query(
            'SELECT tenant_id, file_path, linked_type, mime_type, file_data FROM attachments WHERE filename = $1 OR file_path LIKE $2 LIMIT 1',
            [requestedFilename, `%${requestedFilename}`]
          );
          if (attachLookup.rows.length > 0) {
            attachmentRecord = attachLookup.rows[0];
            let rawDbPath = String(attachmentRecord.file_path || '').replace(/^[/\\]+/, '');
            while (rawDbPath.toLowerCase().startsWith('uploads/') || rawDbPath.toLowerCase().startsWith('uploads\\')) {
              rawDbPath = rawDbPath.replace(/^uploads[/\\]+/i, '');
            }
            const candidatePath = path.resolve(resolvedUploadsDir, rawDbPath);
            if (!candidatePath.startsWith(resolvedUploadsDir + path.sep)) return res.status(403).json({status:'error',message:'Invalid file path.'});
            if (candidatePath.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(candidatePath) && !fs.statSync(candidatePath).isDirectory()) {
              filePath = candidatePath;
            } else if (attachmentRecord.file_data) {
              // Self-healing: reconstruct file on disk or stream buffer
              try {
                const targetDir = path.dirname(candidatePath);
                if (!fs.existsSync(targetDir)) {
                  fs.mkdirSync(targetDir, { recursive: true });
                }
                fs.writeFileSync(candidatePath, Buffer.from(attachmentRecord.file_data, 'base64'));
                filePath = candidatePath;
              } catch (writeErr) {
                res.setHeader('Content-Type', attachmentRecord.mime_type || 'image/png');
                return res.send(Buffer.from(attachmentRecord.file_data, 'base64'));
              }
            }
          }
        } catch (dbErr) {
          console.warn('[Uploads Security] Fallback lookup error:', dbErr.message);
        }
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return res.status(404).json({ status: 'error', message: 'File not found.' });
      }

      // 3. Extract Authentication Token (Header or Query Param)
      let token = null;
      const authHeader = req.headers['authorization'];
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
      } else if (req.query && req.query.token) {
        token = String(req.query.token).trim();
      }

      let authenticatedUser = null;
      if (token) {
        try {
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          authenticatedUser = decoded.user || decoded;
        } catch (jwtErr) {
          // Token provided but invalid or expired (never log token content)
          return res.status(401).json({ status: 'error', message: 'Invalid or expired authorization token.' });
        }
      }

      const filename = path.basename(filePath);

      // Look up attachment record for tenant isolation check if not already loaded
      if (!attachmentRecord) {
        try {
          const attachRes = await db.query(
            'SELECT tenant_id, linked_type FROM attachments WHERE filename = $1 OR file_path LIKE $2 LIMIT 1',
            [filename, `%${filename}`]
          );
          if (attachRes.rows.length > 0) {
            attachmentRecord = attachRes.rows[0];
          }
        } catch (dbErr) {
          console.error('[Uploads Security] Database lookup error:', dbErr.message);
        }
      }

      // 4. Authorization & Tenant Isolation Enforcement
      // Unauthenticated request handling:
      if (!authenticatedUser) {
        // Public tenant branding logos & image assets are permitted for invoice/quotation rendering
        const isTenantLogo = attachmentRecord && String(attachmentRecord.linked_type).toLowerCase() === 'tenant';

        if (isTenantLogo) {
          return res.sendFile(filePath);
        }
        return res.status(401).json({ status: 'error', message: 'Authentication required to access this file.' });
      }

      // Authenticated User: Verify Tenant Isolation
      const userTenantId = authenticatedUser.tenant_id;

      // WhatsApp files isolation: /uploads/whatsapp/:tenantId/*
      const relativeToUploads = path.relative(resolvedUploadsDir, filePath);
      const parts = relativeToUploads.split(path.sep);

      if (parts[0] === 'whatsapp' && parts.length >= 3) {
        const fileTenantId = parts[1];
        if (userTenantId && String(fileTenantId).toLowerCase() !== String(userTenantId).toLowerCase()) {
          return res.status(403).json({ status: 'error', message: 'Access denied: File belongs to another organization.' });
        }
        return res.sendFile(filePath);
      }

      // Tenant directory-level isolation check: /uploads/:tenantId/*
      if (parts.length >= 2 && parts[0] !== 'whatsapp') {
        const pathTenantId = parts[0];
        // If the path is under a specific tenant UUID/identifier, verify match
        if (userTenantId && pathTenantId !== 'common' && String(pathTenantId).toLowerCase() !== String(userTenantId).toLowerCase()) {
          // If it's a public tenant logo, allow read access
          const isTenantLogo = attachmentRecord && String(attachmentRecord.linked_type).toLowerCase() === 'tenant';
          if (!isTenantLogo) {
            return res.status(403).json({ status: 'error', message: 'Access denied: File belongs to another organization.' });
          }
        }
      }

      // Attachments DB record isolation: Verify tenant_id matches
      if (attachmentRecord && attachmentRecord.tenant_id && userTenantId) {
        if (String(attachmentRecord.tenant_id).toLowerCase() !== String(userTenantId).toLowerCase()) {
          const isTenantLogo = String(attachmentRecord.linked_type).toLowerCase() === 'tenant';
          if (!isTenantLogo) {
            return res.status(403).json({ status: 'error', message: 'Access denied: File belongs to another organization.' });
          }
        }
      }

      // Deliver file
      return res.sendFile(filePath);
    } catch (err) {
      console.error('[Uploads Security] Server error during file delivery:', err.message);
      return res.status(500).json({ status: 'error', message: 'Internal server error processing file request.' });
    }
  };
}

module.exports = secureUploads;
