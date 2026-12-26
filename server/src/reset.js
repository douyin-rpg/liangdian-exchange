import { existsSync, rmSync } from 'node:fs';
import { loadConfig } from './config.js';

const config = loadConfig();
if (config.dbPath === ':memory:') {
  console.log('当前 DB_PATH 为内存数据库，无需清理。');
  process.exit(0);
}

const targets = [config.dbPath, `${config.dbPath}-wal`, `${config.dbPath}-shm`, `${config.dbPath}-journal`];
let removed = 0;
for (const target of targets) {
  if (existsSync(target)) {
    rmSync(target, { force: true });
    removed += 1;
  }
}
console.log(removed > 0
  ? `已重置数据库（移除 ${removed} 个文件）。下次启动会重新生成管理员与业务规则，普通用户需重新注册。`
  : '数据库尚不存在，无需重置。');
