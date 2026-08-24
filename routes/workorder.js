const express = require('express');
const pool = require('../db');
const router = express.Router();

// GET /api/workorder - 작업지시 목록
router.get('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT
        woh.id                      AS header_id,
        woh.work_order_number       AS order_number,
        woh.input_date,
        woh.completion_date,
        woh.created_at,
        wr.serial_number,
        wr.template_name            AS work_type,
        wr.receipt_date,
        wr.desired_delivery_date,
        pr.product_name,
        pr.product_code,
        COUNT(wod.id)               AS total_steps,
        SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) AS completed_steps,
        (
          SELECT p2.process_name
          FROM work_order_details wod2
          JOIN processes p2 ON wod2.process_id = p2.id
          WHERE wod2.work_order_header_id = woh.id
            AND wod2.status NOT IN ('Completed','COMP')
          ORDER BY wod2.sequence_order ASC
          LIMIT 1
        ) AS current_process,
        CASE
          WHEN COUNT(wod.id) = 0 THEN '시작전'
          WHEN SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) = COUNT(wod.id) THEN '완료'
          WHEN SUM(CASE WHEN wod.status = 'PROC' THEN 1 ELSE 0 END) > 0 THEN '진행중'
          WHEN woh.input_date IS NOT NULL THEN '진행중'
          ELSE '시작전'
        END AS status,
        -- ✅ 이슈 카운트 추가
        (
          SELECT COUNT(*) FROM process_issues pi
          WHERE pi.work_order_id = woh.id
            AND (pi.result IS NULL OR pi.result = '' OR pi.result = '미처리')
        ) AS pending_issues,
        (
          SELECT COUNT(*) FROM process_issues pi
          WHERE pi.work_order_id = woh.id
            AND pi.result IS NOT NULL AND pi.result != '' AND pi.result != '미처리'
        ) AS resolved_issues
      FROM work_order_headers woh
      LEFT JOIN work_requests      wr  ON woh.work_request_id    = wr.id
      LEFT JOIN products           pr  ON wr.product_code_id     = pr.id
      LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
      GROUP BY
        woh.id, woh.work_order_number, woh.input_date, woh.completion_date, woh.created_at,
        wr.serial_number, wr.template_name, wr.receipt_date, wr.desired_delivery_date,
        pr.product_name, pr.product_code
      ORDER BY woh.created_at DESC
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[workorder/list]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// GET /api/workorder/products - 제품 목록
router.get('/products', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT id, product_code, product_name FROM products WHERE is_active = 1 ORDER BY product_name`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// GET /api/workorder/types/:product_id - 제품별 타입 목록
router.get('/types/:product_id', async (req, res) => {
  const { product_id } = req.params;
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT DISTINCT type_name FROM process_flows WHERE product_id = ? ORDER BY type_name ASC`,
      [product_id]
    );
    res.json({ success: true, list: rows.map(r => r.type_name) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// GET /api/workorder/processes/:product_id?type=N
router.get('/processes/:product_id', async (req, res) => {
  const { product_id } = req.params;
  const { type } = req.query;
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT
        pfs.sequence_order,
        pfs.step_type,
        p.id            AS process_id,
        p.process_code,
        p.process_name,
        p.department_id,
        d.department_name
      FROM process_flow_steps pfs
      JOIN process_flows  pf ON pfs.process_flow_id = pf.id
      JOIN processes       p  ON pfs.process_id     = p.id
      LEFT JOIN departments d ON p.department_id    = d.id
      WHERE pf.product_id = ? AND pf.type_name = ?
      ORDER BY pfs.sequence_order ASC
    `, [product_id, type]);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// GET /api/workorder/detail/:header_id - 상세
router.get('/detail/:header_id', async (req, res) => {
  const { header_id } = req.params;
  const conn = await pool.getConnection();
  try {
    const [header] = await conn.query(`
      SELECT woh.*, wr.serial_number, wr.template_name AS work_type,
             wr.receipt_date, wr.desired_delivery_date,
             pr.product_name, pr.product_code
      FROM work_order_headers woh
      LEFT JOIN work_requests wr ON woh.work_request_id  = wr.id
      LEFT JOIN products      pr ON wr.product_code_id   = pr.id
      WHERE woh.id = ?
    `, [header_id]);

    const [steps] = await conn.query(`
      SELECT wod.*, p.process_name, p.process_code, d.department_name
      FROM work_order_details wod
      LEFT JOIN processes   p ON wod.process_id    = p.id
      LEFT JOIN departments d ON wod.department_id = d.id
      WHERE wod.work_order_header_id = ?
      ORDER BY wod.sequence_order ASC
    `, [header_id]);

    // ✅ 이슈 이력 추가
    const [issues] = await conn.query(`
      SELECT
        pi.id, pi.issue_code, pi.issue_content, pi.occurred_at,
        pi.severity, pi.result,
        p.process_name,
        u.name AS reporter_name,
        nc.judgment, nc.root_cause, nc.countermeasures, nc.nc_number
      FROM process_issues pi
      LEFT JOIN processes        p  ON pi.process_id       = p.id
      LEFT JOIN users            u  ON pi.created_by_id    = u.employee_number
      LEFT JOIN non_conformances nc ON nc.process_issue_id = pi.id
      WHERE pi.work_order_id = ?
      ORDER BY pi.created_at DESC
    `, [header_id]);

    res.json({ success: true, header: header[0], steps, issues });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// POST /api/workorder/start - 작업시작
router.post('/start', async (req, res) => {
  const { header_ids } = req.body;
  if (!header_ids || !header_ids.length) {
    return res.status(400).json({ success: false, error: '작업지시를 선택해주세요.' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const today = new Date().toISOString().slice(0, 10);
    let count = 0;

    for (const header_id of header_ids) {
      const [hdr] = await conn.query(
        `SELECT id, input_date FROM work_order_headers WHERE id = ?`,
        [header_id]
      );
      if (!hdr.length || hdr[0].input_date) continue;

      await conn.query(
        `UPDATE work_order_headers SET input_date = ? WHERE id = ?`,
        [today, header_id]
      );

      const [firstStep] = await conn.query(
        `SELECT id FROM work_order_details WHERE work_order_header_id = ? ORDER BY sequence_order ASC LIMIT 1`,
        [header_id]
      );
      if (firstStep.length > 0) {
        await conn.query(
          `UPDATE work_order_details SET scheduled_input_date = ?, status = 'Scheduled' WHERE id = ?`,
          [today, firstStep[0].id]
        );
      }
      count++;
    }

    await conn.commit();
    res.json({ success: true, message: `${count}개 작업 시작 처리 완료` });
  } catch (err) {
    await conn.rollback();
    console.error('[workorder/start]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// POST /api/workorder - 작업지시 생성
router.post('/', async (req, res) => {
  const { product_id, serial_number, work_type, receipt_date, desired_delivery_date, note, processes } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const now = new Date();
    const ymd = `${String(now.getFullYear()).slice(2)}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
    const [last] = await conn.query(
      `SELECT work_order_number FROM work_order_headers WHERE work_order_number LIKE ? ORDER BY work_order_number DESC LIMIT 1`,
      [`WO${ymd}%`]
    );
    const seq = last.length > 0 ? parseInt(last[0].work_order_number.slice(-3)) + 1 : 1;
    const work_order_number = `WO${ymd}${String(seq).padStart(3, '0')}`;

    const [wrResult] = await conn.query(
      `INSERT INTO work_requests
         (work_request_number, product_code_id, serial_number, template_name, receipt_date, desired_delivery_date, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, 5)`,
      [`REQ${ymd}${String(seq).padStart(3,'0')}`, product_id, serial_number, work_type, receipt_date, desired_delivery_date || null]
    );
    const work_request_id = wrResult.insertId;

    const [wohResult] = await conn.query(
      `INSERT INTO work_order_headers (work_order_number, work_request_id) VALUES (?, ?)`,
      [work_order_number, work_request_id]
    );
    const header_id = wohResult.insertId;

    for (let i = 0; i < processes.length; i++) {
      const proc = processes[i];
      await conn.query(
        `INSERT INTO work_order_details
           (work_order_header_id, sequence_order, process_id, department_id, status, scheduled_input_date)
         VALUES (?, ?, ?, ?, 'Pending', ?)`,
        [header_id, proc.sequence_order || i + 1, proc.process_id, proc.department_id, receipt_date]
      );
    }

    await conn.commit();
    res.json({ success: true, work_order_number, header_id });
  } catch (err) {
    await conn.rollback();
    console.error('[workorder/create]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
