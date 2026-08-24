const express = require('express');
const pool = require('../db');
const router = express.Router();

// GET /api/issues/templates - 재작업 템플릿 목록
router.get('/templates', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT template_name, COUNT(*) AS step_count
      FROM additional_process_sequences
      WHERE is_active = 1
      GROUP BY template_name
      ORDER BY template_name
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/issues/templates/:name - 템플릿 상세 공정
router.get('/templates/:name', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT aps.*, p.process_name, p.department_id, d.department_name
      FROM additional_process_sequences aps
      JOIN processes p ON aps.process_id = p.id
      LEFT JOIN departments d ON p.department_id = d.id
      WHERE aps.template_name = ? AND aps.is_active = 1
      ORDER BY aps.sequence_order ASC
    `, [req.params.name]);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/issues/pending - 미처리 이슈 목록
router.get('/pending', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT DISTINCT
        pi.id, pi.issue_code, pi.issue_content, pi.occurred_at,
        pi.severity, pi.issue_type, pi.result,
        pi.work_order_id, pi.process_id,
        woh.work_order_number,
        wr.serial_number,
        pr.product_name,
        p.process_name,
        u.name AS reporter_name,
        MIN(wod.sequence_order) AS current_sequence
      FROM process_issues pi
      LEFT JOIN work_order_headers woh ON pi.work_order_id    = woh.id
      LEFT JOIN work_requests      wr  ON woh.work_request_id = wr.id
      LEFT JOIN products           pr  ON pi.product_id       = pr.id
      LEFT JOIN processes          p   ON pi.process_id       = p.id
      LEFT JOIN users              u   ON pi.created_by_id    = u.employee_number
      LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
        AND wod.process_id = pi.process_id
      WHERE pi.result IS NULL OR pi.result = '' OR pi.result = '미처리'
      GROUP BY pi.id, pi.issue_code, pi.issue_content, pi.occurred_at,
        pi.severity, pi.issue_type, pi.result,
        pi.work_order_id, pi.process_id,
        woh.work_order_number, wr.serial_number,
        pr.product_name, p.process_name, u.name
      ORDER BY pi.created_at DESC
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// GET /api/issues/history - 처리 이력
router.get('/history', async (req, res) => {
  const { keyword, from, to } = req.query;
  const conn = await pool.getConnection();
  try {
    let q = `
      SELECT
        pi.id, pi.issue_code, pi.issue_content, pi.occurred_at,
        pi.severity, pi.result,
        woh.work_order_number,
        wr.serial_number,
        pr.product_name,
        p.process_name,
        u.name AS reporter_name,
        nc.judgment, nc.root_cause, nc.countermeasures, nc.nc_number
      FROM process_issues pi
      LEFT JOIN work_order_headers woh ON pi.work_order_id    = woh.id
      LEFT JOIN work_requests      wr  ON woh.work_request_id = wr.id
      LEFT JOIN products           pr  ON pi.product_id       = pr.id
      LEFT JOIN processes          p   ON pi.process_id       = p.id
      LEFT JOIN users              u   ON pi.created_by_id    = u.employee_number
      LEFT JOIN non_conformances   nc  ON nc.process_issue_id = pi.id
      WHERE pi.result IS NOT NULL AND pi.result != '' AND pi.result != '미처리'
    `;
    const params = [];
    if (keyword) {
      q += ` AND (woh.work_order_number LIKE ? OR wr.serial_number LIKE ? OR pr.product_name LIKE ?)`;
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (from) { q += ` AND DATE(pi.occurred_at) >= ?`; params.push(from); }
    if (to)   { q += ` AND DATE(pi.occurred_at) <= ?`; params.push(to); }
    q += ` ORDER BY pi.created_at DESC`;
    const [rows] = await conn.query(q, params);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// POST /api/issues - 이슈 등록
router.post('/', async (req, res) => {
  const { work_order_id, process_id, product_id, issue_content, severity, issue_type, created_by_id } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const now = new Date();
    const ymd = `${String(now.getFullYear()).slice(2)}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
    const [last] = await conn.query(
      `SELECT issue_code FROM process_issues WHERE issue_code LIKE ? ORDER BY issue_code DESC LIMIT 1`,
      [`ISS${ymd}%`]
    );
    const seq = last.length > 0 ? parseInt(last[0].issue_code.slice(-3)) + 1 : 1;
    const issue_code = `ISS${ymd}${String(seq).padStart(3, '0')}`;

    const [result] = await conn.query(
      `INSERT INTO process_issues
         (issue_code, work_order_id, issue_content, occurred_at, process_id, product_id, severity, issue_type, created_by_id, result)
       VALUES (?, ?, ?, NOW(), ?, ?, ?, ?, ?, '미처리')`,
      [issue_code, work_order_id, issue_content, process_id || null, product_id || null, severity || 'General', issue_type || null, created_by_id || null]
    );

    // ✅ 해당 공정 상태를 'Issue'로 변경 (작업스테이션에서 진행 차단)
    if (work_order_id && process_id) {
      await conn.query(
        `UPDATE work_order_details 
         SET status = 'Issue' 
         WHERE work_order_header_id = ? AND process_id = ? AND status IN ('Scheduled', 'PROC', 'Handover')`,
        [work_order_id, process_id]
      );
    }

    await conn.commit();
    res.json({ success: true, issue_code, id: result.insertId });
  } catch (err) {
    await conn.rollback();
    console.error('[issues/create]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

// POST /api/issues/:id/judge - 판정 처리
router.post('/:id/judge', async (req, res) => {
  const { id } = req.params;
  const { judgment, root_cause, countermeasures, template_name, work_order_id, insert_after_sequence } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 이슈 결과 업데이트
    await conn.query(`UPDATE process_issues SET result = ? WHERE id = ?`, [judgment, id]);

    // 이슈 내용 조회 (issue_memo에 저장할 내용)
    const [[issue]] = await conn.query(
      `SELECT work_order_id, process_id, issue_content FROM process_issues WHERE id = ?`, [id]
    );

    // NC 채번 및 등록
    const now = new Date();
    const ymd = `${String(now.getFullYear()).slice(2)}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
    const [lastNc] = await conn.query(
      `SELECT nc_number FROM non_conformances WHERE nc_number LIKE ? ORDER BY nc_number DESC LIMIT 1`,
      [`NC${ymd}%`]
    );
    const seq = lastNc.length > 0 ? parseInt(lastNc[0].nc_number.slice(-3)) + 1 : 1;
    const nc_number = `NC${ymd}${String(seq).padStart(3, '0')}`;
    await conn.query(
      `INSERT INTO non_conformances (nc_number, process_issue_id, root_cause, judgment, countermeasures) VALUES (?, ?, ?, ?, ?)`,
      [nc_number, id, root_cause || null, judgment, countermeasures || null]
    );

    // ✅ 템플릿 공정 삽입 (재작업/현장조치 시)
    if ((judgment === '재작업' || judgment === '현장조치') && template_name && issue.work_order_id) {
      const [steps] = await conn.query(`
        SELECT aps.*, p.department_id
        FROM additional_process_sequences aps
        JOIN processes p ON aps.process_id = p.id
        WHERE aps.template_name = ? AND aps.is_active = 1
        ORDER BY aps.sequence_order ASC
      `, [template_name]);

      if (steps.length > 0) {
        // 이슈 발생 공정의 sequence_order 찾기
        const [[currentDetail]] = await conn.query(
          `SELECT sequence_order FROM work_order_details 
           WHERE work_order_header_id = ? AND process_id = ? 
           ORDER BY sequence_order ASC LIMIT 1`,
          [issue.work_order_id, issue.process_id]
        );
        const after = currentDetail ? currentDetail.sequence_order : (insert_after_sequence || 0);

        // 기존 공정 순서 밀기
        await conn.query(
          `UPDATE work_order_details SET sequence_order = sequence_order + ? 
           WHERE work_order_header_id = ? AND sequence_order > ?`,
          [steps.length, issue.work_order_id, after]
        );

        // ✅ issue_memo에 이슈내용 + 판정 저장해서 삽입
        const issueMemo = JSON.stringify({
          issue_id:      id,
          issue_content: issue.issue_content,
          judgment:      judgment,
          template_name: template_name,
        });

        const today = now.toISOString().slice(0, 10);
        for (let i = 0; i < steps.length; i++) {
          await conn.query(
            `INSERT INTO work_order_details 
               (work_order_header_id, sequence_order, process_id, department_id, status, scheduled_input_date, issue_memo) 
             VALUES (?, ?, ?, ?, 'Scheduled', ?, ?)`,
            [issue.work_order_id, after + i + 1, steps[i].process_id, steps[i].department_id, today, issueMemo]
          );
        }
        // ✅ 템플릿이 있으면 Issue 원복하지 않음 (템플릿 공정 전부 완료 후 원복)
      } else {
        // 템플릿 공정이 없으면 즉시 원복
        if (issue.work_order_id && issue.process_id) {
          await conn.query(
            `UPDATE work_order_details SET status = 'Scheduled' 
             WHERE work_order_header_id = ? AND process_id = ? AND status = 'Issue'`,
            [issue.work_order_id, issue.process_id]
          );
        }
      }
    } else {
      // ✅ 재작업/현장조치 아닌 경우(부적합/폐기) 즉시 원복
      if (issue.work_order_id && issue.process_id) {
        await conn.query(
          `UPDATE work_order_details SET status = 'Scheduled' 
           WHERE work_order_header_id = ? AND process_id = ? AND status = 'Issue'`,
          [issue.work_order_id, issue.process_id]
        );
      }
    }

    await conn.commit();
    res.json({ success: true, nc_number });
  } catch (err) {
    await conn.rollback();
    console.error('[issues/judge]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally { conn.release(); }
});

module.exports = router;
