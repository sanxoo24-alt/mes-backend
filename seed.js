const pool = require('./db');
async function seed() {
  const conn = await pool.getConnection();

  try {
    await conn.query(`SET FOREIGN_KEY_CHECKS = 0`);
    await conn.query(`TRUNCATE TABLE ummDB.processes`);
    await conn.query(`SET FOREIGN_KEY_CHECKS = 1`);
    const processes = [
      [1,  null, 'PROC0001', '공정01', '입출고',   null, 0],
      [2,  null, 'PROC0002', '공정02', '검사 파트', 2, 1],
      [3,  null, 'PROC0003', '공정03', '본딩 파트', 3, 2],
      [4,  null, 'PROC0004', '공정04', '가공 파트', 1, 2],
      [5,  null, 'PROC0005', '공정05', '본딩 파트', 3, 2],
      [6,  null, 'PROC0006', '공정06', '외주',     null, 0],
      [7,  null, 'PROC0007', '공정07', '외주',     null, 0],
      [8,  null, 'PROC0008', '공정08', '외주',     null, 0],
      [9,  null, 'PROC0009', '공정09', '검사 파트', 2, 1],
      [10, null, 'PROC0010', '공정10', '본딩 파트', 3, 2],
      [11, null, 'PROC0011', '공정11', '본딩 파트', 3, 2],
      [12, null, 'PROC0012', '공정12', '본딩 파트', 3, 1],
      [13, null, 'PROC0013', '공정13', '검사 파트', 2, 1],
      [14, null, 'PROC0014', '공정14', '본딩 파트', 3, 2],
      [15, null, 'PROC0015', '공정15', '검사 파트', 2, 1],
      [16, null, 'PROC0016', '공정16', '검사 파트', 2, 1],
      [17, null, 'PROC0017', '공정17', '가공 파트', 1, 2],
      [18, null, 'PROC0018', '공정18', '가공 파트', 1, 2],
      [19, null, 'PROC0019', '공정19', '가공 파트', 1, 2],
      [20, null, 'PROC0020', '공정20', '가공 파트', 1, 2],
      [21, null, 'PROC0021', '공정21', '가공 파트', 1, 1],
      [22, null, 'PROC0022', '공정22', '가공 파트', 1, 1],
      [23, null, 'PROC0023', '공정23', '본딩 파트', 3, 2],
      [24, null, 'PROC0024', '공정24', '검사 파트', 2, 1],
      [25, null, 'PROC0025', '공정25', '검사 파트', 2, 1],
      [26, null, 'PROC0026', '공정26', '검사 파트', 2, 1],
      [27, null, 'PROC0027', '공정27', '검사 파트', 2, 1],
      [28, null, 'PROC0028', '공정28', '입출고',   null, 0],
      [29, null, 'PROC0029', '공정29', '입출고',   null, 0],
    ];
    for (const [id, product_id, code, name, dept, dept_id, tat] of processes) {
      await conn.query(
        'INSERT INTO ummDB.processes (id, product_id, process_code, process_name, department, department_id, tat, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        [id, product_id, code, name, dept, dept_id, tat]
      );
    }
    console.log('✅ 공정 29개 등록 완료!');
  } catch (err) {
    console.error('❌ 오류:', err.message);
  } finally {
    conn.release();
    process.exit();
  }
}
seed();
