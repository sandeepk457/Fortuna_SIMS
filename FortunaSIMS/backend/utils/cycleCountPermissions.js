const { buildPermissionMap, permissionsFor } = require("./cycleCountRules");
const { pool, sendError } = require("./cycleCountDb");

const CACHE_MS = 60000;

let cached = null;
let version = 0;

const loadPermissionMap = async (db = pool) => {
  if (cached && cached.expiresAt > Date.now()) {
    return cached.map;
  }
  const loadingVersion = version;
  const { rows } = await db.query("SELECT role, permission FROM cycle_count_role_permissions");
  const map = buildPermissionMap(rows);
  if (loadingVersion === version) {
    cached = { map, expiresAt: Date.now() + CACHE_MS };
  }
  return map;
};

const clearPermissionCache = () => {
  version += 1;
  cached = null;
};

const ensurePermissions = async (req) => {
  if (!req.permissions) {
    req.permissionMap = await loadPermissionMap();
    req.permissions = permissionsFor(req.permissionMap, req.user && req.user.role);
  }
};

const attachPermissions = async (req, res, next) => {
  try {
    await ensurePermissions(req);
  } catch (error) {
    return sendError(res, error, "Failed to load permissions.");
  }
  return next();
};

const requirePermission = (...permissions) => async (req, res, next) => {
  try {
    await ensurePermissions(req);
  } catch (error) {
    return sendError(res, error, "Failed to load permissions.");
  }
  if (!permissions.some((permission) => req.permissions[permission])) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission for this action.",
    });
  }
  return next();
};

module.exports = {
  loadPermissionMap,
  clearPermissionCache,
  attachPermissions,
  requirePermission,
};
