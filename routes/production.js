const express = require('express');
const router = express.Router();
const pool = require('../db');

function toYMDStr(v) {
  if (!v) return null;
  const d = new Date(v);
  const offset = d.getTimezoneOffset() * 60000;
  const local = new Date(d.getTime() - offset);
  return local.toISOString().slice(0, 10);
}

// ① GET /api/production/status
router.get('/status', async (req, res) => {
  const { sn } = req.query;
  const conn = await pool.getConnection();
  try {
    const whereClause = sn ? `AND wr.serial_number LIKE ?` : '';
    const params = sn ? [`%${sn}%`] : [];
    const [rows] = await conn.query(`
      SELECT
        woh.id                          AS header_id,
        woh.work_order_number           AS order_number,
        wr.serial_number,
        wr.template_name                AS work_type,
        pr.product_name,
        woh.created_at                  AS input_date,
        woh.completion_date,
        COUNT(wod.id)                   AS total_steps,
        SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) AS completed_steps,
        MAX(CASE WHEN wod.status = 'PROC'      THEN p.process_name END) AS proc_process,
        MAX(CASE WHEN wod.status = 'Handover'  THEN p.process_name END) AS handover_process,
        MIN(CASE WHEN wod.status = 'Scheduled' THEN p.process_name END) AS next_process,
        CASE
          WHEN SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) = COUNT(wod.id)
               AND COUNT(wod.id) > 0 THEN '완료'
          WHEN SUM(CASE WHEN wod.status = 'PROC'     THEN 1 ELSE 0 END) > 0 THEN '진행중'
          WHEN SUM(CASE WHEN wod.status = 'Handover' THEN 1 ELSE 0 END) > 0 THEN '인수인계'
          WHEN SUM(CASE WHEN wod.status = 'Fail'     THEN 1 ELSE 0 END) > 0 THEN '실패'
          ELSE '대기'
        END AS status
      FROM work_order_headers woh
      LEFT JOIN work_requests      wr  ON woh.work_request_id      = wr.id
      LEFT JOIN products           pr  ON wr.product_code_id       = pr.id
      LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
      LEFT JOIN processes          p   ON wod.process_id           = p.id
      WHERE 1=1 ${whereClause}
      GROUP BY woh.id, woh.work_order_number, wr.serial_number,
               wr.template_name, pr.product_name, woh.created_at, woh.completion_date
      ORDER BY woh.created_at DESC
    `, params);

    const list = rows.map(r => ({
      ...r,
      current_process: r.proc_process || r.handover_process || r.next_process || '완료',
      progress_pct: r.total_steps > 0 ? Math.round((r.completed_steps / r.total_steps) * 100) : 0,
    }));
    res.json({ success: true, list });
  } catch (err) {
    console.error('[production/status]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ② GET /api/production/completed
router.get('/completed', async (req, res) => {
  const { keyword, from, to } = req.query;
  const conn = await pool.getConnection();
  try {
    const conditions = [`
      woh.id IN (
        SELECT work_order_header_id FROM work_order_details
        GROUP BY work_order_header_id
        HAVING COUNT(*) > 0
           AND SUM(CASE WHEN status NOT IN ('Completed','COMP') THEN 1 ELSE 0 END) = 0
      )
    `];
    const params = [];
    if (keyword) {
      conditions.push(`(wr.serial_number LIKE ? OR pr.product_name LIKE ? OR woh.work_order_number LIKE ?)`);
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    if (from) { conditions.push(`DATE(woh.input_date) >= ?`); params.push(from); }
    if (to)   { conditions.push(`DATE(woh.input_date) <= ?`); params.push(to); }

    const [rows] = await conn.query(`
      SELECT
        woh.id                              AS header_id,
        woh.work_order_number               AS order_number,
        wr.serial_number,
        wr.template_name                    AS work_type,
        pr.product_name,
        r.receipt_date                      AS received_date,
        woh.input_date,
        MAX(wod.end_time)                   AS completed_date,
        DATEDIFF(MAX(wod.end_time), r.receipt_date) AS tat_days,
        COUNT(wod.id)                       AS total_steps,
        woh.note
      FROM work_order_headers woh
      LEFT JOIN work_requests      wr  ON woh.work_request_id      = wr.id
      LEFT JOIN products           pr  ON wr.product_code_id       = pr.id
      LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
      LEFT JOIN receipts           r   ON r.work_request_id        = wr.id
      WHERE ${conditions.join(' AND ')}
      GROUP BY woh.id, woh.work_order_number, wr.serial_number,
               wr.template_name, pr.product_name,
               r.receipt_date, woh.input_date, woh.note
      ORDER BY MAX(wod.end_time) DESC
    `, params);
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[production/completed]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③ GET /api/production/plan
router.get('/plan', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [pending] = await conn.query(`
      SELECT
        wr.id                     AS request_id,
        wr.work_request_number,
        wr.serial_number,
        wr.template_name          AS work_type,
        wr.receipt_date,
        wr.desired_delivery_date,
        wr.note,
        pr.product_name,
        pr.id                     AS product_id,
        pr.product_code
      FROM work_requests wr
      LEFT JOIN products pr ON wr.product_code_id = pr.id
      LEFT JOIN work_order_headers woh ON woh.work_request_id = wr.id
      WHERE woh.id IS NULL
      ORDER BY wr.receipt_date ASC
    `);

    const [scheduled] = await conn.query(`
      SELECT
        woh.id                    AS header_id,
        woh.work_order_number     AS order_number,
        woh.input_date,
        woh.completion_date,
        wr.serial_number,
        wr.template_name          AS work_type,
        pr.product_name,
        CASE
          WHEN SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) = COUNT(wod.id)
               AND COUNT(wod.id) > 0 THEN '완료'
          WHEN SUM(CASE WHEN wod.status = 'PROC' THEN 1 ELSE 0 END) > 0 THEN '진행중'
          ELSE '대기'
        END AS status
      FROM work_order_headers woh
      LEFT JOIN work_requests      wr  ON woh.work_request_id      = wr.id
      LEFT JOIN products           pr  ON wr.product_code_id       = pr.id
      LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
      GROUP BY woh.id, woh.work_order_number, woh.input_date,
               woh.completion_date, wr.serial_number,
               wr.template_name, pr.product_name
      ORDER BY woh.input_date ASC
    `);

    res.json({ success: true, pending, scheduled });
  } catch (err) {
    console.error('[production/plan]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③-a GET /api/production/plan/steps
router.get('/plan/steps', async (req, res) => {
  const { product_id, type_name } = req.query;
  const conn = await pool.getConnection();
  try {
    const [steps] = await conn.query(`
      SELECT
        pfs.sequence_order,
        pfs.step_type,
        pfs.tat,
        p.id            AS process_id,
        p.process_name,
        p.process_code,
        p.department_id,
        d.department_name
      FROM process_flow_steps pfs
      JOIN process_flows pf ON pfs.process_flow_id = pf.id
      LEFT JOIN processes   p ON pfs.process_id = p.id
      LEFT JOIN departments d ON p.department_id = d.id
      WHERE pf.product_id = ? AND pf.type_name = ?
      ORDER BY pfs.sequence_order ASC
    `, [product_id, type_name]);

    // 인수인계 공정에 다음 공정 department_id 자동 채우기
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].process_id === null) {
        for (let j = i + 1; j < steps.length; j++) {
          if (steps[j].process_id !== null) {
            steps[i].department_id   = steps[j].department_id;
            steps[i].department_name = steps[j].department_name;
            break;
          }
        }
      }
    }

    res.json({ success: true, steps });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③-b GET /api/production/plan/calendar
router.get('/plan/calendar', async (req, res) => {
  const { year, month } = req.query;
  const conn = await pool.getConnection();
  try {
    const from = `${year}-${String(month).padStart(2,'0')}-01`;
    const to   = `${year}-${String(month).padStart(2,'0')}-31`;

    const [rows] = await conn.query(`
      SELECT
        wod.id                        AS detail_id,
        wod.sequence_order,
        wod.status,
        wod.scheduled_input_date      AS scheduled_date,
        woh.id                        AS header_id,
        woh.work_order_number         AS order_number,
        wr.serial_number,
        wr.template_name              AS work_type,
        pr.product_name,
        p.process_name,
        p.process_code,
        d.id                          AS department_id,
        d.department_name
      FROM work_order_details wod
      JOIN work_order_headers woh ON wod.work_order_header_id = woh.id
      LEFT JOIN work_requests wr  ON woh.work_request_id = wr.id
      LEFT JOIN products pr       ON wr.product_code_id  = pr.id
      LEFT JOIN processes p       ON wod.process_id      = p.id
      LEFT JOIN departments d     ON wod.department_id   = d.id
      WHERE wod.scheduled_input_date BETWEEN ? AND ?
        AND wod.process_id IS NOT NULL
        AND wod.status != 'Completed'
      ORDER BY wod.scheduled_input_date ASC, d.id ASC, wod.sequence_order ASC
    `, [from, to]);

    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③-c POST /api/production/plan/schedule
router.post('/plan/schedule', async (req, res) => {
  const { request_id, input_date, completion_date, steps } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[wr]] = await conn.query(`
      SELECT wr.*, pr.id AS product_id
      FROM work_requests wr
      LEFT JOIN products pr ON wr.product_code_id = pr.id
      WHERE wr.id = ?
    `, [request_id]);
    if (!wr) throw new Error('작업요청을 찾을 수 없습니다.');

    const d   = new Date(input_date);
    const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
    const [last] = await conn.query(
      `SELECT work_order_number FROM work_order_headers WHERE work_order_number LIKE ? ORDER BY work_order_number DESC LIMIT 1`,
      [`WO${ymd}%`]
    );
    const seq = last.length > 0 ? parseInt(last[0].work_order_number.slice(-3)) + 1 : 1;
    const work_order_number = `WO${ymd}${String(seq).padStart(3, '0')}`;

    const lastStepDate = steps && steps.length > 0 ? steps[steps.length - 1].scheduled_date : completion_date;

    const [wohResult] = await conn.query(`
      INSERT INTO work_order_headers (work_order_number, work_request_id, input_date, completion_date)
      VALUES (?, ?, ?, ?)
    `, [work_order_number, request_id, input_date, lastStepDate || null]);
    const header_id = wohResult.insertId;

    if (steps && steps.length > 0) {
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        const status = i === 0 ? 'Scheduled' : 'Pending';
        const deptId = s.process_id === null
          ? (steps[i + 1]?.department_id || null)
          : s.department_id;
        await conn.query(`
          INSERT INTO work_order_details
            (work_order_header_id, sequence_order, process_id, department_id, status, scheduled_input_date)
          VALUES (?, ?, ?, ?, ?, ?)
        `, [header_id, s.sequence_order, s.process_id || null, deptId, status, s.scheduled_date]);
      }
    } else {
      const [flowSteps] = await conn.query(`
        SELECT pfs.sequence_order, pfs.step_type, p.id AS process_id, p.department_id
        FROM process_flow_steps pfs
        JOIN process_flows pf ON pfs.process_flow_id = pf.id
        LEFT JOIN processes p ON pfs.process_id = p.id
        WHERE pf.product_id = ? AND pf.type_name = ?
        ORDER BY pfs.sequence_order ASC
      `, [wr.product_id, wr.template_name]);

      for (let i = 0; i < flowSteps.length; i++) {
        const s = flowSteps[i];
        const status = i === 0 ? 'Scheduled' : 'Pending';
        const deptId = s.process_id === null
          ? (flowSteps[i + 1]?.department_id || null)
          : s.department_id;
        await conn.query(`
          INSERT INTO work_order_details
            (work_order_header_id, sequence_order, process_id, department_id, status, scheduled_input_date)
          VALUES (?, ?, ?, ?, ?, ?)
        `, [header_id, s.sequence_order || i+1, s.process_id || null, deptId, status, input_date]);
      }
    }

    await conn.commit();
    res.json({ success: true, work_order_number, header_id, steps_created: steps ? steps.length : 0 });
  } catch (err) {
    await conn.rollback();
    console.error('[production/plan/schedule]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③-d GET /api/production/plan/detail/:header_id
router.get('/plan/detail/:header_id', async (req, res) => {
  const { header_id } = req.params;
  const conn = await pool.getConnection();
  try {
    const [[header]] = await conn.query(`
      SELECT woh.*, wr.serial_number, wr.template_name AS work_type,
             pr.product_name, pr.id AS product_id
      FROM work_order_headers woh
      LEFT JOIN work_requests wr ON woh.work_request_id = wr.id
      LEFT JOIN products pr ON wr.product_code_id = pr.id
      WHERE woh.id = ?
    `, [header_id]);

    const [steps] = await conn.query(`
      SELECT wod.id AS detail_id, wod.sequence_order, wod.status,
             wod.scheduled_input_date AS scheduled_date,
             wod.start_time, wod.end_time,
             p.process_name, p.process_code, d.department_name
      FROM work_order_details wod
      LEFT JOIN processes p ON wod.process_id = p.id
      LEFT JOIN departments d ON wod.department_id = d.id
      WHERE wod.work_order_header_id = ?
      ORDER BY wod.sequence_order ASC
    `, [header_id]);

    res.json({ success: true, header, steps });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ③-e PUT /api/production/plan/update-schedule
router.put('/plan/update-schedule', async (req, res) => {
  const { header_id, steps, reason, changed_by } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const s of steps) {
      const [[before]] = await conn.query(
        `SELECT scheduled_input_date FROM work_order_details WHERE id = ?`,
        [s.detail_id]
      );
      const beforeDate = toYMDStr(before?.scheduled_input_date);

      if (beforeDate !== s.scheduled_date) {
        await conn.query(
          `UPDATE work_order_details SET scheduled_input_date = ? WHERE id = ?`,
          [s.scheduled_date, s.detail_id]
        );
        await conn.query(
          `INSERT INTO schedule_change_logs
             (work_order_detail_id, work_order_header_id, before_date, after_date, changed_by, reason)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [s.detail_id, header_id, beforeDate, s.scheduled_date, changed_by || 'admin', reason || '']
        );
      }
    }

    const lastStep = steps[steps.length - 1];
    if (lastStep?.scheduled_date) {
      await conn.query(
        `UPDATE work_order_headers SET completion_date = ? WHERE id = ?`,
        [lastStep.scheduled_date, header_id]
      );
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

// ③-f GET /api/production/plan/logs/:header_id
router.get('/plan/logs/:header_id', async (req, res) => {
  const { header_id } = req.params;
  const conn = await pool.getConnection();
  try {
    const [logs] = await conn.query(`
      SELECT scl.*, wod.sequence_order, p.process_name
      FROM schedule_change_logs scl
      LEFT JOIN work_order_details wod ON scl.work_order_detail_id = wod.id
      LEFT JOIN processes p ON wod.process_id = p.id
      WHERE scl.work_order_header_id = ?
      ORDER BY scl.changed_at DESC
    `, [header_id]);
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// ④ GET /api/production/issues
router.get('/issues', async (req, res) => {
  const { keyword, from, to } = req.query;
  const conn = await pool.getConnection();
  try {
    const conditions = ['1=1'];
    const params = [];
    if (keyword) {
      conditions.push(`(
        wr.serial_number        LIKE ? OR
        pr.product_name         LIKE ? OR
        woh.work_order_number   LIKE ? OR
        p.process_name          LIKE ? OR
        pi.issue_content        LIKE ?
      )`);
      params.push(...Array(5).fill(`%${keyword}%`));
    }
    if (from) { conditions.push(`DATE(pi.occurred_at) >= ?`); params.push(from); }
    if (to)   { conditions.push(`DATE(pi.occurred_at) <= ?`); params.push(to); }

    const [rows] = await conn.query(`
      SELECT
        pi.id                   AS issue_id,
        pi.issue_code,
        pi.issue_content,
        pi.occurred_at,
        pi.severity,
        pi.issue_type,
        pi.result,
        pi.note                 AS issue_note,
        nc.judgment,
        nc.root_cause,
        nc.countermeasures,
        woh.work_order_number   AS order_number,
        pr.product_name,
        wr.serial_number,
        p.process_name,
        u.name                  AS reporter_name
      FROM process_issues pi
      LEFT JOIN work_order_headers woh ON pi.work_order_id    = woh.id
      LEFT JOIN work_requests      wr  ON woh.work_request_id = wr.id
      LEFT JOIN products           pr  ON pi.product_id       = pr.id
      LEFT JOIN processes          p   ON pi.process_id       = p.id
      LEFT JOIN non_conformances   nc  ON nc.process_issue_id = pi.id
      LEFT JOIN users              u   ON pi.created_by_id    = u.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY pi.occurred_at DESC
    `, params);
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[production/issues]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/production/plan/delete/:header_id - 작업지시 삭제
router.delete('/plan/delete/:header_id', async (req, res) => {
  const { header_id } = req.params;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // 작업지시 상세 삭제
    await conn.query(`DELETE FROM work_order_details WHERE work_order_header_id = ?`, [header_id]);
    // 이력 삭제
    await conn.query(`DELETE FROM schedule_change_logs WHERE work_order_header_id = ?`, [header_id]);
    // 작업지시 헤더 삭제
    await conn.query(`DELETE FROM work_order_headers WHERE id = ?`, [header_id]);
    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/production/plan/request/:request_id - 입고 대기 삭제
router.delete('/plan/request/:request_id', async (req, res) => {
  const { request_id } = req.params;
  const conn = await pool.getConnection();
  try {
    await conn.query(`DELETE FROM work_requests WHERE id = ?`, [request_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});
// DELETE /api/production/plan/delete/:header_id - 작업지시 삭제
router.delete('/plan/delete/:header_id', async (req, res) => {
  const { header_id } = req.params;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`DELETE FROM schedule_change_logs WHERE work_order_header_id = ?`, [header_id]);
    await conn.query(`DELETE FROM work_order_details WHERE work_order_header_id = ?`, [header_id]);
    await conn.query(`DELETE FROM work_order_headers WHERE id = ?`, [header_id]);
    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// DELETE /api/production/plan/request/:request_id - 대기 요청 삭제
router.delete('/plan/request/:request_id', async (req, res) => {
  const { request_id } = req.params;
  const conn = await pool.getConnection();
  try {
    await conn.query(`DELETE FROM work_requests WHERE id = ?`, [request_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
