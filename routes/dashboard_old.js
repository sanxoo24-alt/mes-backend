const express = require('express');
const pool = require('../db');

const router = express.Router();

router.get('/', async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const thisMonth = `${year}-${month}`;
        const today = now.toISOString().split('T')[0]; // YYYY-MM-DD in JavaScript

        // 1. 이번달 통계 카드
        const [monthStats] = await conn.query(`
            SELECT
                COUNT(DISTINCT woh.id)                                                        AS total_orders,
                SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END)          AS completed_steps,
                COUNT(wod.id)                                                                 AS total_steps
            FROM work_order_headers woh
            LEFT JOIN work_order_details wod ON wod.work_order_header_id = woh.id
            WHERE DATE_FORMAT(woh.created_at, '%Y-%m') = ?
        `, [thisMonth]);

        // 2. 이번달 완료된 작업지시 수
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

        // 3. 이번달 작업 이슈 수
        const [issueCount] = await conn.query(`
            SELECT COUNT(*) AS cnt
            FROM process_issues
            WHERE DATE_FORMAT(created_at, '%Y-%m') = ?
        `, [thisMonth]);

        // 4. 이번달 부적합 수
        const [ncCount] = await conn.query(`
            SELECT COUNT(*) AS cnt
            FROM non_conformances
            WHERE DATE_FORMAT(created_at, '%Y-%m') = ?
        `, [thisMonth]);

        // 5. 월별 작업 계획 vs 완료 (연간) - FIXED
        const [monthlyChart] = await conn.query(`
            SELECT
                MONTH(woh.created_at)   AS month,
                COUNT(DISTINCT woh.id)  AS planned,
                SUM(CASE
                    WHEN woh.id NOT IN (
                        SELECT wod.work_order_header_id 
                        FROM work_order_details wod 
                        WHERE wod.status NOT IN ('Completed','COMP')
                    ) THEN 1 ELSE 0 END)  AS completed
            FROM work_order_headers woh
            WHERE YEAR(woh.created_at) = ?
            GROUP BY MONTH(woh.created_at)
            ORDER BY month ASC
        `, [year]);

        // 6. 공정 이슈 발생 (부서별)
        const [issueByDept] = await conn.query(`
            SELECT
                d.name  AS department,
                COUNT(*) AS cnt
            FROM process_issues pi
            LEFT JOIN departments d ON pi.department_id = d.id
            WHERE DATE_FORMAT(pi.created_at, '%Y-%m') = ?
            GROUP BY d.name
            ORDER BY cnt DESC
        `, [thisMonth]);

        // 7. 부적합 발생 (월별)
        const [ncByMonth] = await conn.query(`
            SELECT
                MONTH(created_at) AS month,
                COUNT(*)          AS cnt
            FROM non_conformances
            WHERE YEAR(created_at) = ?
            GROUP BY MONTH(created_at)
            ORDER BY month ASC
        `, [year]);

        // 8. 오늘 작업 현황 (부서별) - FIXED
        const [todayByDept] = await conn.query(`
            SELECT
                d.name                                                              AS department,
                COUNT(wod.id)                                                       AS total,
                SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) AS done,
                SUM(CASE WHEN wod.status = 'PROC'               THEN 1 ELSE 0 END)  AS inProgress,
                SUM(CASE WHEN wod.status = 'Scheduled'          THEN 1 ELSE 0 END)  AS waiting
            FROM work_order_details wod
            LEFT JOIN departments d ON wod.department_id = d.id
            WHERE DATE(woh.created_at) = CURDATE()
                AND wod.work_order_header_id = woh.id
            GROUP BY d.name
        `);

        // Alternative approach for query 8 using JOIN with header
        const [todayByDeptAlt] = await conn.query(`
            SELECT
                d.name                                                              AS department,
                COUNT(wod.id)                                                       AS total,
                SUM(CASE WHEN wod.status IN ('Completed','COMP') THEN 1 ELSE 0 END) AS done,
                SUM(CASE WHEN wod.status = 'PROC'               THEN 1 ELSE 0 END)  AS inProgress,
                SUM(CASE WHEN wod.status = 'Scheduled'          THEN 1 ELSE 0 END)  AS waiting
            FROM work_order_details wod
            INNER JOIN work_order_headers woh ON wod.work_order_header_id = woh.id
            LEFT JOIN departments d ON wod.department_id = d.id
            WHERE DATE(woh.created_at) = CURDATE()
            GROUP BY d.name
        `);

        res.json({
            success: true,
            cards: {
                total_orders:     monthStats[0].total_orders     || 0,
                completed_orders: completedOrders[0].cnt         || 0,
                issue_count:      issueCount[0].cnt              || 0,
                nc_count:         ncCount[0].cnt                 || 0,
            },
            monthlyChart,
            issueByDept,
            ncByMonth,
            todayByDept: todayByDeptAlt,
        });
    } catch (err) {
        console.error('[dashboard]', err);
        res.status(500).json({ success: false, error: err.message });
    } finally {
        conn.release();
    }
});

module.exports = router;