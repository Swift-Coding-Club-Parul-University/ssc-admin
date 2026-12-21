const crypto = require("crypto");

/**
 * Resolve configured passcodes from environment.
 * Production deployments fail closed if env keys are missing; local dev/tests keep legacy defaults.
 */
function getConfiguredKeys() {
  const isProd = Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
  return {
    adminKey: process.env.ADMIN_KEY || (isProd ? "" : "sscpu"),
    superAdminKey: process.env.SUPER_ADMIN_KEY || (isProd ? "" : "applessc")
  };
}

/** Timing-safe passcode comparison using fixed-length SHA-256 digests. */
function isAuthorized(reqAdminKey, configuredKey) {
  if (!configuredKey || typeof reqAdminKey !== "string" || !reqAdminKey) return false;
  const hashReq = crypto.createHash("sha256").update(String(reqAdminKey)).digest();
  const hashConf = crypto.createHash("sha256").update(String(configuredKey)).digest();
  return crypto.timingSafeEqual(hashReq, hashConf);
}

/** Validate client passcode against Super Admin and Reviewer Admin keys. */
function verifyAuth(reqAdminKey) {
  const { adminKey, superAdminKey } = getConfiguredKeys();
  if (!adminKey && !superAdminKey) {
    return { isAuthorized: false, isSuperAdmin: false, role: null, misconfigured: true };
  }
  if (!reqAdminKey || typeof reqAdminKey !== "string") {
    return { isAuthorized: false, isSuperAdmin: false, role: null, misconfigured: false };
  }
  if (isAuthorized(reqAdminKey, superAdminKey)) {
    return { isAuthorized: true, isSuperAdmin: true, role: "super_admin", misconfigured: false };
  }
  if (isAuthorized(reqAdminKey, adminKey)) {
    return { isAuthorized: true, isSuperAdmin: false, role: "admin", misconfigured: false };
  }
  return { isAuthorized: false, isSuperAdmin: false, role: null, misconfigured: false };
}

/** Apply standard CORS and no-cache headers for admin API endpoints. */
function setApiHeaders(res, methods) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-key, Authorization");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
}

module.exports = {
  getConfiguredKeys,
  isAuthorized,
  verifyAuth,
  setApiHeaders
};
