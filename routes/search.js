const express = require('express');
const router = express.Router();
const pool = require('../db');

router.get('/', async (req, res) => {
  const { sn } = req.query;
  if (!sn) return res.status(400).json({ success: false, error: '시리얼번호를 입력해주세요!' });

  const conn = await pool.getConnection();
  try {
    // 작업지시 목록
    const [orders] = await conn.query(`
      SELECT
        woh.id                  AS header_id,
        woh.work_order_number   AS order_number,
        woh.created_at,
        woh.completion_date,
        wr.serial_number,
        wr.template_name        AS work_type,
        pr.product_name
      FROM work_order_headers woh
      LEFT JOIN work_requests wr ON woh.work_request_id  = wr.id
      LEFT JOIN products      pr ON wr.product_code_id   = pr.id
      WHERE wr.serial_number LIKE ?
      ORDER BY woh.created_at DESC
    `, [`%${sn}%`]);

    if (orders.length === 0) return res.json({ success: true, orders: [], details: [] });

    const headerIds = orders.map(o => o.header_id);

    // 공정 상세
    const [details] = await conn.query(`
      SELECT
        wod.id                        AS detail_id,
        wod.work_order_header_id      AS header_id,
        wod.sequence_order,
        wod.status,
        wod.scheduled_input_date      AS planned_date,
        wod.start_time,
        wod.end_time,
        p.process_name,
        p.process_code,
        d.department_name             AS department
      FROM work_order_details wod
      LEFT JOIN processes    p ON wod.process_id    = p.id
      LEFT JOIN departments  d ON wod.department_id = d.id
      WHERE wod.work_order_header_id IN (?)
      ORDER BY wod.work_order_header_id DESC, wod.sequence_order ASC
    `, [headerIds]);

    res.json({ success: true, orders, details });
  } catch (err) {
    console.error('[search]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;