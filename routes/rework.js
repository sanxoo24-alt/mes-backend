const express = require('express');
const router = express.Router();
const db = require('../db');

// S/N의 현재 재작업 차수 조회 (다음 차수 계산용)
async function getNextReworkCount(serial_number) {
  const [rows] = await db.query(
    'SELECT COUNT(*) as cnt FROM rework_history WHERE serial_number = ?',
    [serial_number]
  );
  return rows[0].cnt + 1;
}

// 재작업 이력 등록
router.post('/', async (req, res) => {
  const {
    serial_number, reason_code, found_process, issue_detail,
    occurred_date, defect_type, action_taken, judgment,
    judge_name, judge_date, final_judgment, memo,
    // 납기 변경 정보 (있을 때만)
    before_date, after_date, deadline_reason
  } = req.body;

  if (!serial_number) {
    return res.json({ success: false, error: 'S/N은 필수입니다.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const rework_count = await getNextReworkCount(serial_number);

    // 재작업 이력 저장
    const [result] = await conn.query(
      `INSERT INTO rework_history 
        (serial_number, rework_count, reason_code, found_process, issue_detail,
         occurred_date, defect_type, action_taken, judgment,
         judge_name, judge_date, final_judgment, memo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [serial_number, rework_count, reason_code, found_process, issue_detail,
       occurred_date || null, defect_type, action_taken, judgment,
       judge_name, judge_date || null, final_judgment, memo]
    );

    const rework_id = result.insertId;

    // 납기 변경 이력 저장 (입력된 경우만)
    if (before_date && after_date) {
      await conn.query(
        `INSERT INTO deadline_history
          (serial_number, before_date, after_date, reason, rework_history_id)
         VALUES (?, ?, ?, ?, ?)`,
        [serial_number, before_date, after_date, deadline_reason || null, rework_id]
      );
    }

    await conn.commit();
    res.json({ success: true, rework_id, rework_count });

  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// S/N별 재작업 전체 이력 조회
router.get('/:serial_number', async (req, res) => {
  const { serial_number } = req.params;
  try {
    const [reworks] = await db.query(
      `SELECT * FROM rework_history 
       WHERE serial_number = ? 
       ORDER BY rework_count ASC`,
      [serial_number]
    );

    const [deadlines] = await db.query(
      `SELECT * FROM deadline_history 
       WHERE serial_number = ? 
       ORDER BY created_at ASC`,
      [serial_number]
    );

    res.json({ success: true, reworks, deadlines });
  } catch (err) {
    console.error(err);
    res.json({ success: false, error: err.message });
  }
});

// 전체 재작업 목록 (최근 20건)
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT * FROM rework_history 
       ORDER BY created_at DESC 
       LIMIT 20`
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error(err);
    res.json({ success: false, error: err.message });
  }
});

module.exports = router;
// 판정 업데이트
router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  const { judgment, judge_name, judge_date, final_judgment } = req.body;

  try {
    await db.query(
      `UPDATE rework_history 
       SET judgment = ?, judge_name = ?, judge_date = ?, final_judgment = ?
       WHERE id = ?`,
      [judgment, judge_name, judge_date || null, final_judgment, id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.json({ success: false, error: err.message });
  }
});
