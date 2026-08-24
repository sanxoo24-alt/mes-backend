const express = require('express');
const pool = require('../db');
const router = express.Router();

// GET /api/sales/products
router.get('/products', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT id, product_code, product_name FROM products WHERE is_active = 1 ORDER BY product_name`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/sales/types/:product_id - 제품별 타입 목록
router.get('/types/:product_id', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT id, type_name FROM process_flows WHERE product_id = ? ORDER BY type_name`,
      [req.params.product_id]
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/sales/list - 입고 목록
router.get('/list', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT wr.*, pr.product_name, pr.product_code, u.name AS created_by_name
      FROM work_requests wr
      LEFT JOIN products pr ON wr.product_code_id = pr.id
      LEFT JOIN users    u  ON wr.created_by_id   = u.employee_number
      ORDER BY wr.created_at DESC
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// POST /api/sales/register - 입고 등록
router.post('/register', async (req, res) => {
  const { product_id, serial_number, receipt_date, desired_delivery_date, note, template_name } = req.body;
  if (!product_id || !serial_number) {
    return res.status(400).json({ success: false, error: '제품과 S/N은 필수입니다.' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const now = new Date();
    const ymd = `${String(now.getFullYear()).slice(2)}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
    const [last] = await conn.query(
      `SELECT work_request_number FROM work_requests WHERE work_request_number LIKE ? ORDER BY work_request_number DESC LIMIT 1`,
      [`REQ${ymd}%`]
    );
    const seq = last.length > 0 ? parseInt(last[0].work_request_number.slice(-3)) + 1 : 1;
    const work_request_number = `REQ${ymd}${String(seq).padStart(3, '0')}`;

    const [result] = await conn.query(
      `INSERT INTO work_requests (work_request_number, product_code_id, serial_number, receipt_date, desired_delivery_date, note, template_name, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 5)`,
      [work_request_number, product_id, serial_number, receipt_date, desired_delivery_date || null, note || null, template_name || null]
    );
    await conn.commit();
    res.json({ success: true, work_request_number, id: result.insertId });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

module.exports = router;