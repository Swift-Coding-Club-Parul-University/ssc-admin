const { createClient } = require("@supabase/supabase-js");
const { verifyAuth, setApiHeaders } = require("./_lib/auth");

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_PAGE_SIZE = 1000;

module.exports = async function handler(req, res) {
  setApiHeaders(res, "GET, OPTIONS");

  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  // Passcode gate check with timing attack defense (Super Admin or Reviewer Admin)
  const clientKey = req.headers["x-admin-key"] || req.query.key;
  const auth = verifyAuth(clientKey);
  if (auth.misconfigured) {
    res.status(500).json({ error: "Server error: Admin passcodes not configured." });
    return;
  }
  if (!auth.isAuthorized) {
    res.status(401).json({ error: "Unauthorized: Invalid or missing passcode" });
    return;
  }

  if (!supabaseUrl || !supabaseServiceKey) {
    res.status(500).json({ error: "Server error: Supabase credentials not configured." });
    return;
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false }
    });

    // Determine target table: primary registrations vs immutable registrations_backup
    const isBackup = req.query.source === "backup" ||
                     req.query.table === "backup" ||
                     req.query.table === "registrations_backup";

    // Enforce Super Admin on backup archive queries
    if (isBackup && !auth.isSuperAdmin) {
      res.status(403).json({ error: "Forbidden: Access to the immutable backup archive requires Super Admin privileges." });
      return;
    }

    const targetTable = isBackup ? "registrations_backup" : "registrations";

    const maxLimit = Math.max(1, parseInt(req.query.limit, 10) || 10000);
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    // Fetch in <=1000-row chunks so Supabase PostgREST max-rows never silently truncates results
    let rows = [];
    let totalCount = null;
    let cursor = offset;

    while (rows.length < maxLimit) {
      const chunkSize = Math.min(SUPABASE_PAGE_SIZE, maxLimit - rows.length);
      const { data: chunk, count, error } = await supabase
        .from(targetTable)
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(cursor, cursor + chunkSize - 1);

      if (error) {
        res.status(500).json({ error: error.message, table: targetTable });
        return;
      }

      if (totalCount === null && typeof count === "number") {
        totalCount = count;
      }
      if (!chunk || chunk.length === 0) break;

      rows = rows.concat(chunk);
      if (chunk.length < chunkSize) break;
      cursor += chunk.length;
    }

    res.status(200).json({
      is_super_admin: auth.isSuperAdmin,
      role: auth.role,
      table: targetTable,
      is_backup: isBackup,
      count: totalCount !== null ? totalCount : rows.length,
      limit: maxLimit,
      offset: offset,
      rows: rows
    });
  } catch (e) {
    res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
};
