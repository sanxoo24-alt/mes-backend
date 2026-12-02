const express = require('express');
const router = express.Router();
const pool = require('../db');

router.get('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    // 기준 월: 작업지시가 들어 있는 가장 최근 달 (데이터가 없으면 이번 달)
    const [[latest]] = await conn.query(
      `SELECT DATE_FORMAT(MAX(created_at), '%Y-%m') AS ym FROM work_order_headers`
    );
    const now = new Date();
    const thisMonth = latest?.ym
      || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [yearStr, month] = thisMonth.split('-');
    const year = Number(yearStr);

    const [monthStats] = await conn.query(`
      SELECT COUNT(DISTINCT woh.id) AS total_orders
      FROM work_order_headers woh
      WHERE DATE_FORMAT(woh.created_at, '%Y-%m') = ?
    `, [thisMonth]);

    const [completedOrders] = await conn.query(`
      SELECT COUNT(*) AS cnt
      FROM work_order_headers woh
      WHERE DATE_FORMAT(woh.created_at, '%Y-%m') = ?
        AND NOT EXISTS (
          SELECT 1 FROM work_order_details wod
          WHERE wod.work_order_header_id = woh.id
            AND wod.status NOT IN ('Completed','COMP')
        )
    `, [thisMonth]);

    const [ncCount] = await conn.query(`
      SELECT COUNT(*) AS cnt
      FROM non_conformances nc
      JOIN process_issues pi ON nc.process_issue_id = pi.id
      WHERE DATE_FORMAT(pi.created_at, '%Y-%m') = ?
    `, [thisMonth]);

    const [monthlyChart] = await conn.query(`
      SELECT
        MONTH(woh.created_at)  AS month,
        COUNT(DISTINCT woh.id) AS planned,
        SUM(CASE
          WHEN NOT EXISTS (
            SELECT 1 FROM work_order_details wod2
            WHERE wod2.work_order_header_id = woh.id
              AND wod2.status NOT IN ('Completed','COMP')
          ) THEN 1 ELSE 0 END) AS completed
      FROM work_order_headers woh
      WHERE YEAR(woh.created_at) = ?
      GROUP BY MONTH(woh.created_at)
      ORDER BY month ASC
    `, [year]);

    const [ncByMonth] = await conn.query(`
      SELECT
        MONTH(pi.created_at) AS month,
        COUNT(*)             AS cnt
      FROM non_conformances nc
      JOIN process_issues pi ON nc.process_issue_id = pi.id
      WHERE YEAR(pi.created_at) = ?
      GROUP BY MONTH(pi.created_at)
      ORDER BY month ASC
    `, [year]);

    const [todayByDept] = await conn.query(`
      SELECT
        d.department_name AS department,
        COUNT(wod.id) AS total,
        SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) AS done,
        SUM(CASE WHEN wod.status = 'PROC'               THEN 1 ELSE 0 END) AS inProgress,
        SUM(CASE WHEN wod.status = 'Scheduled'          THEN 1 ELSE 0 END) AS waiting
      FROM work_order_details wod
      LEFT JOIN departments d ON wod.department_id = d.id
      WHERE DATE(wod.scheduled_input_date) = CURDATE()
      GROUP BY d.department_name
    `);

    // ✅ WIP: 공정별 대기/진행중 작업 수 (병목 확인용)
    const [wipByProcess] = await conn.query(`
      SELECT
        COALESCE(p.process_name, '인수인계') AS process_name,
        d.department_name,
        COUNT(*) AS wip_count,
        SUM(CASE WHEN wod.status = 'PROC'      THEN 1 ELSE 0 END) AS proc_count,
        SUM(CASE WHEN wod.status = 'Scheduled' THEN 1 ELSE 0 END) AS waiting_count,
        SUM(CASE WHEN wod.status = 'Issue'     THEN 1 ELSE 0 END) AS issue_count
      FROM work_order_details wod
      LEFT JOIN processes   p ON wod.process_id   = p.id
      LEFT JOIN departments d ON wod.department_id = d.id
      WHERE wod.status IN ('Scheduled', 'PROC', 'Handover', 'Issue')
      GROUP BY p.process_name, d.department_name
      ORDER BY wip_count DESC
      LIMIT 10
    `);

    res.json({
      success: true,
      cards: {
        total_orders:     monthStats[0].total_orders  || 0,
        completed_orders: completedOrders[0].cnt      || 0,
        nc_count:         ncCount[0].cnt              || 0,
        month:            Number(month),
        year:             year,
      },
      monthlyChart,
      ncByMonth,
      todayByDept,
      wipByProcess,
    });
  } catch (err) {
    console.error('[dashboard]', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
