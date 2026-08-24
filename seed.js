const pool = require('./db');

async function seed() {
  const conn = await pool.getConnection();
  
  try {
    await conn.query(`SET FOREIGN_KEY_CHECKS = 0`);
    await conn.query(`TRUNCATE TABLE ummDB.processes`);
    await conn.query(`SET FOREIGN_KEY_CHECKS = 1`);

    const processes = [
      [1,  null, 'PROC0001', '입고', '입출고', null, 0],
      [2,  null, 'PROC0002', '수입검사', '검사 파트', 2, 1],
      [3,  null, 'PROC0003', '디본딩', '본딩 파트', 3, 2],
      [4,  null, 'PROC0004', '포러스 제거', '가공 파트', 1, 2],
      [5,  null, 'PROC0005', '신품 바디 포러스 압입', '본딩 파트', 3, 2],
      [6,  null, 'PROC0006', '코팅 출하', '외주', null, 0],
      [7,  null, 'PROC0007', '부분코팅 외주가공', '외주', null, 0],
      [8,  null, 'PROC0008', '전체코팅 외주가공', '외주', null, 0],
      [9,  null, 'PROC0009', '코팅 검사', '검사 파트', 2, 1],
      [10, null, 'PROC0010', '수리품 포러스 압입', '본딩 파트', 3, 2],
      [11, null, 'PROC0011', '신품 도포', '본딩 파트', 3, 2],
      [12, null, 'PROC0012', '신품도포 후', '본딩 파트', 3, 1],
      [13, null, 'PROC0013', '바디 플로우', '검사 파트', 2, 1],
      [14, null, 'PROC0014', '댐본딩', '본딩 파트', 3, 2],
      [15, null, 'PROC0015', '본딩후 검사', '검사 파트', 2, 1],
      [16, null, 'PROC0016', '본딩 후 플로우', '검사 파트', 2, 1],
      [17, null, 'PROC0017', '표면가공', '가공 파트', 1, 2],
      [18, null, 'PROC0018', '오스카', '가공 파트', 1, 2],
      [19, null, 'PROC0019', '그루브', '가공 파트', 1, 2],
      [20, null, 'PROC0020', '엠보싱', '가공 파트', 1, 2],
      [21, null, 'PROC0021', '엠보싱 제거', '가공 파트', 1, 1],
      [22, null, 'PROC0022', '전세정', '가공 파트', 1, 1],
      [23, null, 'PROC0023', '전극조립', '본딩 파트', 3, 2],
      [24, null, 'PROC0024', '2차세정', '검사 파트', 2, 1],
      [25, null, 'PROC0025', 'FINAL검사', '검사 파트', 2, 1],
      [26, null, 'PROC0026', 'FINAL세정', '검사 파트', 2, 1],
      [27, null, 'PROC0027', 'FINAL판정', '검사 파트', 2, 1],
      [28, null, 'PROC0028', '출하 예정', '입출고', null, 0],
      [29, null, 'PROC0029', '실제 출하', '입출고', null, 0],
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
