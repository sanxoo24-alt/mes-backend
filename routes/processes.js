const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/processes - 전체 목록
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.id, p.process_code, p.process_name, p.department, p.department_id,
              d.department_name, p.tat, p.bom_code_id, p.is_active, p.note, p.registered_at
       FROM processes p
       LEFT JOIN departments d ON p.department_id = d.id
       ORDER BY p.registered_at DESC`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[processes/get]', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/processes - 신규 등록
router.post('/', async (req, res) => {
  const { process_code, process_name, department_id, tat, note } = req.body;
  if (!process_code || !process_name) {
    return res.status(400).json({ success: false, error: '공정코드와 공정명은 필수입니다.' });
  }
  try {
    const [result] = await pool.query(
      `INSERT INTO processes (process_code, process_name, department_id, tat, note, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [process_code, process_name, department_id || null, tat || null, note || null]
    );
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ success: false, error: '이미 존재하는 공정코드입니다.' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/processes/:id - 수정
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { process_code, process_name, department_id, tat, note, is_active } = req.body;
  try {
    await pool.query(
      `UPDATE processes SET process_code=?, process_name=?, department_id=?, tat=?, note=?, is_active=? WHERE id=?`,
      [process_code, process_name, department_id || null, tat || null, note || null, is_active, id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/processes/:id - 비활성화
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query(`UPDATE processes SET is_active = 0 WHERE id = ?`, [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;