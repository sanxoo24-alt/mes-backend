const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/process-flow/products - 제품 목록
router.get('/products', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, product_code, product_name FROM products WHERE is_active = 1 ORDER BY product_name`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/process-flow/all-processes - 전체 공정 목록
router.get('/all-processes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.id, p.process_code, p.process_name, d.department_name
       FROM processes p
       LEFT JOIN departments d ON p.department_id = d.id
       WHERE p.is_active = 1
       ORDER BY p.department_id, p.process_name`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/process-flow/:product_id - 제품별 타입 + 공정 순서
router.get('/:product_id', async (req, res) => {
  const { product_id } = req.params;
  try {
    const [flows] = await pool.query(
      `SELECT id, type_name, type_description FROM process_flows WHERE product_id = ? ORDER BY type_name`,
      [product_id]
    );
    const result = [];
    for (const flow of flows) {
      const [steps] = await pool.query(
       `SELECT pfs.id, pfs.id AS step_id, pfs.process_id, pfs.sequence_order, pfs.step_type, pfs.tat,
        COALESCE(p.process_code, 'HO') AS process_code,
        COALESCE(p.process_name, '인수인계') AS process_name,
        COALESCE(d.department_name, '-') AS department_name
         FROM process_flow_steps pfs
         LEFT JOIN processes p ON pfs.process_id = p.id
         LEFT JOIN departments d ON p.department_id = d.id
         WHERE pfs.process_flow_id = ?
         ORDER BY pfs.sequence_order ASC`,
        [flow.id]
      );
      result.push({ ...flow, steps });
    }
    res.json({ success: true, list: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/process-flow/type - 타입 추가
router.post('/type', async (req, res) => {
  const { product_id, type_name, type_description } = req.body;
  if (!product_id || !type_name) {
    return res.status(400).json({ success: false, error: '제품과 타입명은 필수입니다.' });
  }
  try {
    const [exist] = await pool.query(
      `SELECT id FROM process_flows WHERE product_id = ? AND type_name = ?`,
      [product_id, type_name]
    );
    if (exist.length > 0) {
      return res.status(400).json({ success: false, error: '이미 존재하는 타입명입니다.' });
    }
    const [result] = await pool.query(
      `INSERT INTO process_flows (product_id, type_name, type_description) VALUES (?, ?, ?)`,
      [product_id, type_name, type_description || null]
    );
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/process-flow/type/:flow_id - 타입 삭제
router.delete('/type/:flow_id', async (req, res) => {
  const { flow_id } = req.params;
  try {
    await pool.query(`DELETE FROM process_flow_steps WHERE process_flow_id = ?`, [flow_id]);
    await pool.query(`DELETE FROM process_flows WHERE id = ?`, [flow_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/process-flow/:flow_id/steps - 공정 추가
router.post('/:flow_id/steps', async (req, res) => {
  const { flow_id } = req.params;
  const { process_id, step_type, sequence_order, tat } = req.body;
  try {
    // 현재 마지막 순서 번호 조회
    const [last] = await pool.query(
      `SELECT COALESCE(MAX(sequence_order), 0) + 1 AS next_order FROM process_flow_steps WHERE process_flow_id = ?`,
      [flow_id]
    );
    const nextOrder = sequence_order || last[0].next_order;

    const [result] = await pool.query(
      `INSERT INTO process_flow_steps (process_flow_id, process_id, step_type, sequence_order, tat)
       VALUES (?, ?, ?, ?, ?)`,
      [flow_id, process_id || null, step_type || '작업', nextOrder, tat || null]
    );
    res.json({ success: true, id: result.insertId, step_id: result.insertId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/process-flow/step/:step_id - 공정 삭제
router.delete('/step/:step_id', async (req, res) => {
  const { step_id } = req.params;
  try {
    await pool.query(`DELETE FROM process_flow_steps WHERE id = ?`, [step_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/process-flow/:flow_id/reorder - 순서 저장
router.put('/:flow_id/reorder', async (req, res) => {
  const { flow_id } = req.params;
  const { steps } = req.body;
  console.log('reorder steps:', JSON.stringify(steps));
  try {
    await pool.query(`DELETE FROM process_flow_steps WHERE process_flow_id = ?`, [flow_id]);
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      await pool.query(
        `INSERT INTO process_flow_steps (process_flow_id, process_id, step_type, sequence_order, tat)
         VALUES (?, ?, ?, ?, ?)`,
        [flow_id, step.process_id || null, step.step_type || '작업', i + 1, step.tat || null]
      );
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
