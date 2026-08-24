const express = require('express');
const pool = require('../db');
const router = express.Router();

// GET /api/nc/search-workorder
router.get('/search-workorder', async (req, res) => {
  const { keyword } = req.query;
  if (!keyword) return res.json({ success: true, list: [] });
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT woh.work_order_number, wr.serial_number, pr.product_name, pr.product_code
      FROM work_order_headers woh
      LEFT JOIN work_requests wr ON woh.work_request_id = wr.id
      LEFT JOIN products      pr ON wr.product_code_id  = pr.id
      WHERE woh.work_order_number LIKE ? OR wr.serial_number LIKE ?
      ORDER BY woh.created_at DESC LIMIT 10
    `, [`%${keyword}%`, `%${keyword}%`]);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/nc/managers
router.get('/managers', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`SELECT employee_number, name FROM users ORDER BY name`);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/nc - 이슈 + NC 통합 목록
router.get('/', async (req, res) => {
  const { keyword, judgment } = req.query;
  const conn = await pool.getConnection();
  try {
    let query = `
      SELECT
        pi.id,
        pi.issue_code,
        pi.issue_content,
        pi.occurred_at  AS created_at,
        pi.severity,
        pi.result,
        COALESCE(nc.judgment, pi.result) AS judgment,
        nc.nc_number,
        nc.root_cause,
        nc.countermeasures,
        woh.work_order_number,
        wr.serial_number,
        pr.product_name,
        p.process_name,
        p.process_code,
        u.name AS reporter_name,
        nc.id  AS nc_id
      FROM process_issues pi
      LEFT JOIN work_order_headers woh ON pi.work_order_id    = woh.id
      LEFT JOIN work_requests      wr  ON woh.work_request_id = wr.id
      LEFT JOIN products           pr  ON pi.product_id       = pr.id
      LEFT JOIN processes          p   ON pi.process_id       = p.id
      LEFT JOIN users              u   ON pi.created_by_id    = u.employee_number
      LEFT JOIN non_conformances   nc  ON nc.process_issue_id = pi.id
      WHERE 1=1
    `;
    const params = [];

    if (keyword) {
      query += ` AND (woh.work_order_number LIKE ? OR wr.serial_number LIKE ? OR pr.product_name LIKE ? OR pi.issue_code LIKE ?)`;
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (judgment && judgment !== '전체') {
      if (judgment === '미처리') {
        query += ` AND (pi.result IS NULL OR pi.result = '' OR pi.result = '미처리')`;
      } else {
        query += ` AND nc.judgment = ?`;
        params.push(judgment);
      }
    }

    query += ` ORDER BY pi.created_at DESC`;
    const [rows] = await conn.query(query, params);
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[nc/list]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/nc/:id
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT
        pi.*,
        pi.occurred_at AS created_at,
        COALESCE(nc.judgment, pi.result) AS judgment,
        nc.nc_number, nc.root_cause, nc.countermeasures, nc.id AS nc_id,
        woh.work_order_number,
        wr.serial_number,
        pr.product_name,
        p.process_name,
        u.name AS reporter_name
      FROM process_issues pi
      LEFT JOIN work_order_headers woh ON pi.work_order_id    = woh.id
      LEFT JOIN work_requests      wr  ON woh.work_request_id = wr.id
      LEFT JOIN products           pr  ON pi.product_id       = pr.id
      LEFT JOIN processes          p   ON pi.process_id       = p.id
      LEFT JOIN users              u   ON pi.created_by_id    = u.employee_number
      LEFT JOIN non_conformances   nc  ON nc.process_issue_id = pi.id
      WHERE pi.id = ?
    `, [id]);
    if (!rows.length) return res.status(404).json({ success: false, error: '데이터 없음' });
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

module.exports = router;
