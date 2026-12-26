import { createApp } from './app.js';

const app = createApp();

try {
  const dataStatus = await app.refreshMarketData();
  console.log(`  行情      ${dataStatus.live ? 'CoinGecko / CoinStats 实时数据' : '备用行情快照'}`);
  console.log(`  实时行情  ${dataStatus.markets?.provider || 'CoinGecko'}（${dataStatus.realtimeRefreshMs || 15000}ms） · K线 ${dataStatus.kline?.provider || 'Gate.io'}（${dataStatus.kline?.ok ? '已同步' : '未同步'}）`);
  const address = await app.listen();
  const displayHost = address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address;
  const url = `http://${displayHost}:${address.port}`;
  console.log('');
  console.log('  LUMEN EXCHANGE  /  数字资产交易平台');
  console.log('  ------------------------------------------------');
  console.log(`  URL       ${url}`);
  console.log(`  钱包      ${app.walletService?.mode === 'onchain' ? 'USDT TRC20 / ERC20 链上钱包' : '账户账本模式'}`);
  console.log('  模式      公开行情 · 链上充值 · 人工审核链上出款');
  console.log('  停止服务  Ctrl+C');
  console.log('');
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${app.config.port} 已被占用。请关闭旧进程，或设置 PORT=其他端口 后重试。`);
  } else {
    console.error('启动失败：', error);
  }
  await app.close();
  process.exitCode = 1;
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await app.close();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
