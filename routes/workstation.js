const express = require('express');
const router = express.Router();
const pool = require('../db');

const BASE_SELECT = `
  SELECT
    wod.id AS detail_id,
    wod.status,
    wod.start_time,
    wod.end_time,
    wod.scheduled_input_date AS planned_date,
    wod.department_id,
    wod.sequence_order,
    wod.issue_memo,
    woh.id AS header_id,
    woh.work_order_number AS order_number,
    p.process_name,
    p.process_code,
    p.id AS process_id,
    COALESCE(wr.serial_number,'') AS serial_number,
    COALESCE(pr.product_name,'') AS product_name,
    COALESCE(pr.id, 0) AS product_id,
    COALESCE(wr.template_name,'') AS work_type
  FROM work_order_details wod
  JOIN work_order_headers woh ON wod.work_order_header_id = woh.id
  LEFT JOIN processes p ON wod.process_id = p.id
  LEFT JOIN work_requests wr ON woh.work_request_id = wr.id
  LEFT JOIN products pr ON wr.product_code_id = pr.id
`;

// GET /api/workstation/today?department_id=
router.get('/today', async (req, res) => {
  const { department_id } = req.query;
  const conn = await pool.getConnection();
  try {
    const today = new Date().toISOString().slice(0, 10);

    const [handovers] = await conn.query(
      BASE_SELECT + `WHERE wod.department_id = ? AND wod.status = 'Handover' ORDER BY wod.id DESC`,
      [department_id]
    );
    const [waiting] = await conn.query(
      BASE_SELECT + `WHERE wod.department_id = ? AND wod.status = 'Scheduled' ORDER BY wod.id ASC`,
      [department_id]
    );
    const [inProgress] = await conn.query(
      BASE_SELECT + `WHERE wod.department_id = ? AND wod.status = 'PROC' ORDER BY wod.start_time ASC`,
      [department_id]
    );
    const [completed] = await conn.query(
      BASE_SELECT + `WHERE wod.department_id = ? AND wod.status IN ('Completed','COMP') AND DATE(wod.end_time) = ? ORDER BY wod.end_time DESC`,
      [department_id, today]
    );
    const [issues] = await conn.query(
      BASE_SELECT + `WHERE wod.department_id = ? AND wod.status = 'Issue' ORDER BY wod.id DESC`,
      [department_id]
    );

    const goal = handovers.length + waiting.length + inProgress.length + completed.length;
    res.json({
      success: true,
      stats: { goal, inProgress: inProgress.length, completed: completed.length },
      handovers, waiting, inProgress, completed, issues,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// POST /api/workstation/start
router.post('/start', async (req, res) => {
  const { detail_id } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.query(
      `UPDATE work_order_details SET start_time = NOW(), status = 'PROC' WHERE id = ? AND status = 'Scheduled'`,
      [detail_id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// POST /api/workstation/end
router.post('/end', async (req, res) => {
  const { detail_id } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. 현재 공정 완료
    await conn.query(
      `UPDATE work_order_details SET end_time = NOW(), status = 'Completed' WHERE id = ?`,
      [detail_id]
    );

    // 2. 현재 공정 정보
    const [[current]] = await conn.query(
      `SELECT work_order_header_id, sequence_order, issue_memo FROM work_order_details WHERE id = ?`,
      [detail_id]
    );

    // ✅ 이슈 메모가 있는 공정이 완료된 경우 → 같은 issue_id의 공정 전부 완료됐는지 체크
    if (current.issue_memo) {
      try {
        const memo = JSON.parse(current.issue_memo);
        const issue_id = memo.issue_id;

        if (issue_id) {
          // 같은 issue_id를 가진 미완료 공정 확인
          const [remaining] = await conn.query(
            `SELECT id FROM work_order_details 
             WHERE work_order_header_id = ? 
               AND issue_memo LIKE ? 
               AND status NOT IN ('Completed', 'COMP')
               AND id != ?`,
            [current.work_order_header_id, `%"issue_id":"${issue_id}"%`, detail_id]
          );

          // 모든 이슈 관련 공정이 완료되면 Issue 상태 공정 원복
          if (remaining.length === 0) {
            await conn.query(
              `UPDATE work_order_details SET status = 'Scheduled' 
               WHERE work_order_header_id = ? AND status = 'Issue'`,
              [current.work_order_header_id]
            );
          }
        }
      } catch (e) {
        console.error('issue_memo 파싱 오류:', e);
      }
    }

    // 3. 다음 공정 찾기 (Pending)
    const [[next]] = await conn.query(
      `SELECT id, process_id, department_id FROM work_order_details
       WHERE work_order_header_id = ?
         AND sequence_order = ?
         AND status = 'Pending'
       LIMIT 1`,
      [current.work_order_header_id, current.sequence_order + 1]
    );

    if (next) {
      const nextStatus = next.process_id === null ? 'Handover' : 'Scheduled';
      if (next.process_id === null && (next.department_id === null || next.department_id === undefined)) {
        const [[nextNext]] = await conn.query(
          `SELECT department_id FROM work_order_details
           WHERE work_order_header_id = ? AND sequence_order = ?
           LIMIT 1`,
          [current.work_order_header_id, current.sequence_order + 2]
        );
        await conn.query(
          `UPDATE work_order_details SET status = ?, department_id = ? WHERE id = ?`,
          [nextStatus, nextNext?.department_id || null, next.id]
        );
      } else {
        await conn.query(
          `UPDATE work_order_details SET status = ? WHERE id = ?`,
          [nextStatus, next.id]
        );
      }
    }

    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// POST /api/workstation/accept
router.post('/accept', async (req, res) => {
  const { detail_id } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `UPDATE work_order_details SET status = 'Completed', end_time = NOW() WHERE id = ? AND status = 'Handover'`,
      [detail_id]
    );

    const [[current]] = await conn.query(
      `SELECT work_order_header_id, sequence_order FROM work_order_details WHERE id = ?`,
      [detail_id]
    );

    const [[next]] = await conn.query(
      `SELECT id, process_id, department_id FROM work_order_details
       WHERE work_order_header_id = ?
         AND sequence_order = ?
         AND status = 'Pending'
       LIMIT 1`,
      [current.work_order_header_id, current.sequence_order + 1]
    );

    if (next) {
      if (next.process_id === null && (next.department_id === null || next.department_id === undefined)) {
        const [[nextNext]] = await conn.query(
          `SELECT department_id FROM work_order_details
           WHERE work_order_header_id = ? AND sequence_order = ?
           LIMIT 1`,
          [current.work_order_header_id, current.sequence_order + 2]
        );
        await conn.query(
          `UPDATE work_order_details SET status = 'Scheduled', department_id = ? WHERE id = ?`,
          [nextNext?.department_id || null, next.id]
        );
      } else {
        await conn.query(
          `UPDATE work_order_details SET status = 'Scheduled' WHERE id = ?`,
          [next.id]
        );
      }
    }

    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
