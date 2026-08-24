// routes/auth.js
const express = require('express');
const router = express.Router();
const pool = require('../db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'mes_secret_key_2026';

// =============================================
// POST /api/auth/login — 로그인
// =============================================
router.post('/login', async (req, res) => {
  const { emp_id, password } = req.body;

  if (!emp_id || !password) {
    return res.status(400).json({ message: '사번과 패스워드를 입력해주세요.' });
  }

  try {
    // users 테이블에서 사번으로 조회
    const [rows] = await pool.query(
      `SELECT u.employee_number, u.name, u.password, u.access_level,
              d.department_name as department
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.employee_number = ?`,
      [emp_id]
    );
console.log('찾은 유저:', rows[0]);
console.log('입력한 비번:', password);
console.log('DB 비번:', rows[0]?.password);

    if (rows.length === 0) {
      return res.status(401).json({ message: '사번 또는 패스워드가 올바르지 않습니다.' });
    }

    const user = rows[0];

    // 패스워드 확인 (bcrypt 또는 평문 둘 다 지원)
    let isValid = false;
    if (user.password.startsWith('$2b$') || user.password.startsWith('$2a$')) {
      // bcrypt 해시인 경우
      isValid = await bcrypt.compare(password, user.password);
    } else {
      // 평문인 경우 (임시 - 나중에 bcrypt로 전환 권장)
      isValid = (password === user.password);
    }

    if (!isValid) {
      return res.status(401).json({ message: '사번 또는 패스워드가 올바르지 않습니다.' });
    }

    // JWT 토큰 발급 (24시간 유효)
    const token = jwt.sign(
      {
        emp_id: user.employee_number,
        name: user.name,
        department: user.department,
        access_level: user.access_level
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: '로그인 성공',
      token,
      user: {
        emp_id: user.employee_number,
        name: user.name,
        department: user.department,
        access_level: user.access_level
      }
    });

  } catch (err) {
    console.error('로그인 오류:', err);
    res.status(500).json({ message: '서버 오류가 발생했습니다.' });
  }
});

// =============================================
// GET /api/auth/me — 현재 로그인 유저 정보
// =============================================
router.get('/me', async (req, res) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: '인증 토큰이 없습니다.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    res.json({ user: decoded });
  } catch (err) {
    return res.status(401).json({ message: '유효하지 않은 토큰입니다.' });
  }
});

// =============================================
// POST /api/auth/logout — 로그아웃 (클라이언트에서 토큰 삭제)
// =============================================
router.post('/logout', (req, res) => {
  res.json({ message: '로그아웃 되었습니다.' });
});

module.exports = router;
