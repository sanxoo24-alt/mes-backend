const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/products - 전체 목록
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, product_code, product_name, is_active, note, registered_at
       FROM products ORDER BY registered_at DESC`
    );
    res.json({ success: true, list: rows });
  } catch (err) {
    console.error('[products/get]', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/products - 신규 등록
router.post('/', async (req, res) => {
  const { product_code, product_name, note } = req.body;
  if (!product_code || !product_name) {
    return res.status(400).json({ success: false, error: '제품코드와 제품명은 필수입니다.' });
  }
  try {
    const [result] = await pool.query(
      `INSERT INTO products (product_code, product_name, note, is_active) VALUES (?, ?, ?, 1)`,
      [product_code, product_name, note || null]
    );
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ success: false, error: '이미 존재하는 제품코드입니다.' });
    }
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/products/:id - 수정
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { product_code, product_name, note, is_active } = req.body;
  try {
    await pool.query(
      `UPDATE products SET product_code=?, product_name=?, note=?, is_active=? WHERE id=?`,
      [product_code, product_name, note || null, is_active, id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/products/:id - 비활성화
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query(`UPDATE products SET is_active = 0 WHERE id = ?`, [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
