const express = require('express');
const router = express.Router();
const pool = require('../db');

// 공정 전체 목록
router.get('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT p.id, p.process_code, p.process_name, p.department_id, p.is_active,
             d.department_name AS department
      FROM processes p
      LEFT JOIN departments d ON p.department_id = d.id
      ORDER BY p.department_id ASC, p.id ASC
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// 공정 추가
router.post('/', async (req, res) => {
  const { process_code, process_name, department_id } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.query(`
      INSERT INTO processes (process_code, process_name, department_id, is_active)
      VALUES (?, ?, ?, 1)
    `, [process_code, process_name, department_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// 공정 수정
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { process_name, department_id, is_active } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.query(`
      UPDATE processes
      SET process_name = ?, department_id = ?, is_active = ?
      WHERE id = ?
    `, [process_name, department_id, is_active, id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// 공정 흐름 단계 조회
router.get('/flow-steps', async (req, res) => {
  const { product_code, type } = req.query;
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT pfs.id, pfs.sequence_order, pfs.step_type, pfs.process_id,
             p.process_name
      FROM process_flow_steps pfs
      LEFT JOIN processes p   ON pfs.process_id      = p.id
      JOIN process_flows  pf  ON pfs.process_flow_id = pf.id
      JOIN products       pr  ON pf.product_id        = pr.id
      WHERE pr.product_code = ? AND pf.type_name = ?
      ORDER BY pfs.sequence_order ASC
    `, [product_code, type]);
    res.json({ success: true, steps: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// 공정 흐름 단계 저장 (전체 교체)
router.post('/flow-steps', async (req, res) => {
  const { product_code, type, steps } = req.body;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [flows] = await conn.query(`
      SELECT pf.id FROM process_flows pf
      JOIN products pr ON pf.product_id = pr.id
      WHERE pr.product_code = ? AND pf.type_name = ?
    `, [product_code, type]);

    if (flows.length === 0) throw new Error('공정흐름을 찾을 수 없습니다.');
    const flow_id = flows[0].id;

    await conn.query('DELETE FROM process_flow_steps WHERE process_flow_id = ?', [flow_id]);

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      await conn.query(`
        INSERT INTO process_flow_steps (process_flow_id, process_id, sequence_order, step_type)
        VALUES (?, ?, ?, ?)
      `, [flow_id, step.process_id || null, i + 1, step.step_type || '작업']);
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

// 전체 공정 목록 (드롭다운용)
router.get('/all', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT p.*, d.department_name AS department
      FROM processes p
      LEFT JOIN departments d ON p.department_id = d.id
      ORDER BY p.id ASC
    `);
    res.json({ success: true, processes: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

// 부서 목록
router.get('/departments', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT id, department_name FROM departments ORDER BY id ASC
    `);
    res.json({ success: true, list: rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;