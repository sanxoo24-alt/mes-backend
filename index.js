const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
require('dotenv').config();

const workstationRouter       = require('./routes/workstation');
const workorderRouter         = require('./routes/workorder');
const dashboardRouter         = require('./routes/dashboard');
const processRouter           = require('./routes/process');
const searchRouter            = require('./routes/search');
const reworkRouter            = require('./routes/rework');
const productionRouter        = require('./routes/production');
const processFlowRouter       = require('./routes/process-flow');
const additionalProcessRouter = require('./routes/additional-process');
const authRouter              = require('./routes/auth');
const productsRouter          = require('./routes/products');
const processesRouter         = require('./routes/processes');
const ncRouter = require('./routes/nc');
const issuesRouter = require('./routes/issues');
const salesRouter  = require('./routes/sales');
const app = express();

app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

app.use('/api/auth',               authRouter);
app.use('/api/products',           productsRouter);
app.use('/api/processes',          processesRouter);
app.use('/api/workorder',          workorderRouter);
app.use('/api/workstation',        workstationRouter);
app.use('/api/dashboard',          dashboardRouter);
app.use('/api/process',            processRouter);
app.use('/api/search',             searchRouter);
app.use('/api/rework',             reworkRouter);
app.use('/api/production',         productionRouter);
app.use('/api/process-flow',       processFlowRouter);
app.use('/api/additional-process', additionalProcessRouter);
app.use('/api/nc', ncRouter);
app.use('/api/issues', issuesRouter);
app.use('/api/sales',  salesRouter);
app.get('/', (req, res) => {
  res.json({ message: '내 MES 백엔드 서버 실행 중!' });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`서버 실행 중! 포트: ${PORT}`);
});