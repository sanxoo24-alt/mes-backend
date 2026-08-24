const pool = require('./db');

async function seedTest() {
    const conn = await pool.getConnection();
    
    try {
        // 테스트 작업지시 헤더 2개 넣기
        await conn.query(`
            INSERT IGNORE INTO ummDB.work_order_headers 
            (order_number, product_code, serial_number, receive_date, created_by)
            VALUES 
            ('WO-2026-001', 'ESC-001', 'SN-001', '2026-04-14', 'admin'),
            ('WO-2026-002', 'ESC-001', 'SN-002', '2026-04-14', 'admin')
        `);
        console.log('✅ 작업지시 헤더 등록 완료!');

        // 테스트 작업지시 상세 (오늘 날짜로)
        await conn.query(`
            INSERT IGNORE INTO ummDB.work_order_details
            (order_number, process_code, planned_start_date, planned_end_date, status)
            VALUES
            ('WO-2026-001', 'PROC0003', '2026-04-14', '2026-04-14', '대기'),
            ('WO-2026-001', 'PROC0017', '2026-04-14', '2026-04-14', '계획'),
            ('WO-2026-002', 'PROC0002', '2026-04-14', '2026-04-14', '대기'),
            ('WO-2026-002', 'PROC0014', '2026-04-14', '2026-04-14', '계획')
        `);
        console.log('✅ 작업지시 상세 등록 완료!');

    } catch (err) {
        console.error('❌ 오류:', err.message);
    } finally {
        conn.release();
        process.exit();
    }
}

seedTest();