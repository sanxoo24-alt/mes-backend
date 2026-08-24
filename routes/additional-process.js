const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/additional-process - 템플릿 목록
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT template_name, COUNT(*) as process_count, MAX(registered_at) as updated_at
       FROM additional_process_sequences
       WHERE is_active = 1
       GROUP BY template_name
       ORDER BY MAX(registered_at) DESC`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/additional-process/:template_name - 템플릿 상세
router.get('/:template_name', async (req, res) => {
  const { template_name } = req.params;
  try {
    const [rows] = await pool.query(
      `SELECT aps.id, aps.sequence_order, aps.step_type,
              p.id as process_id, p.process_name, p.process_code,
              d.department_name
       FROM additional_process_sequences aps
       LEFT JOIN processes p ON aps.process_id = p.id
       LEFT JOIN departments d ON p.department_id = d.id
       WHERE aps.template_name = ? AND aps.is_active = 1
       ORDER BY aps.sequence_order ASC`,
      [template_name]
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/additional-process - 템플릿 저장 (전체 교체)
router.post('/', async (req, res) => {
  const { template_name, steps } = req.body;
  if (!template_name) {
    return res.status(400).json({ success: false, error: '템플릿명은 필수입니다.' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // 기존 삭제
    await conn.query(
      `UPDATE additional_process_sequences SET is_active = 0 WHERE template_name = ?`,
      [template_name]
    );
    // 새로 삽입
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      await conn.query(
        `INSERT INTO additional_process_sequences (template_name, process_id, sequence_order, step_type, is_active)
         VALUES (?, ?, ?, ?, 1)`,
        [template_name, step.process_id || null, i + 1, step.step_type || '작업']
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

// DELETE /api/additional-process/:template_name - 템플릿 삭제
router.delete('/:template_name', async (req, res) => {
  const { template_name } = req.params;
  try {
    await pool.query(
      `UPDATE additional_process_sequences SET is_active = 0 WHERE template_name = ?`,
      [template_name]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;