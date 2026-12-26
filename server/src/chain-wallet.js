import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { AppError, notFound } from './errors.js';
import { fromUnits } from './money.js';
import {
  changeBalance,
  getBalance,
  withTransaction,
  writeLedger,
} from './db.js';
import { recordAudit } from './admin.js';
import { creditReferralBonuses } from './account.js';
import { publicWithdrawal, reviewWithdrawal, validAddress } from './funding.js';

/**
 * Production-shaped on-chain USDT wallet.
 *
 * Deposits are detected by watching the public chain for transfers to a
 * per-user derived address. Withdrawals only become paid after an operator
 * approves them and the signed transaction is confirmed on chain. A failed
 * transaction unlocks the user's funds again. There is deliberately no code
 * path which invents a transaction hash or marks a withdrawal paid without a
 * receipt from the chain.
 *
 * The built-in gateway talks to Ethereum JSON-RPC and TronGrid/TronWeb using a
 * BIP-39 wallet configured by the operator. It can be swapped for another
 * gateway (custodian, HSMs, webhook indexer) by passing `overrides.walletGateway`.
 */

const NETWORK_KEYS = ['TRC20', 'ERC20'];
const USDT_DECIMALS = 6;
const USDT_SCALE = 100n; // 1e8 ledger units per USDT, 1e6 raw token units per USDT
const TRANSFER_ABI = ['event Transfer(address indexed from, address indexed to, uint256 value)', 'function transfer(address to, uint256 value) returns (bool)'];

function nowValue() {
  return Date.now();
}

function reference(prefix) {
  return `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;
}

function errorText(error) {
  const raw = error?.shortMessage || error?.reason || error?.message || String(error);
  return String(raw).replace(/\s+/g, ' ').trim().slice(0, 280);
}

function alreadyBroadcastError(error) {
  return /already known|already exists|already in block chain|transaction already|DUP_TRANSACTION|known transaction|already imported|nonce too low/i.test(errorText(error));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let libraryCache = null;

function loadLibraries() {
  if (libraryCache) return libraryCache;
  const require = createRequire(import.meta.url);
  try {
    require('../vendor/ethers.umd.min.js');
    const ethers = globalThis.ethers;
    if (!ethers?.HDNodeWallet || !ethers?.JsonRpcProvider) {
      throw new Error('ethers UMD bundle did not expose the expected API');
    }
    // TronWeb's browser UMD bundle expects `self` to exist at load time.
    globalThis.self ||= globalThis;
    const tronPackage = require('../vendor/tronweb.umd.cjs');
    const TronWeb = tronPackage.TronWeb || tronPackage.default;
    if (typeof TronWeb !== 'function') throw new Error('TronWeb bundle did not expose a constructor');
    libraryCache = { ethers, HDNodeWallet: ethers.HDNodeWallet, TronWeb };
    return libraryCache;
  } catch (error) {
    throw new AppError('WALLET_LIBRARY_UNAVAILABLE', `链上钱包依赖加载失败：${errorText(error)}`, 503);
  }
}

function getMnemonic(config, ethers) {
  let phrase = String(config.walletMnemonic || '').trim();
  const file = config.walletMnemonicFile;
  if (!phrase && file && existsSync(file)) {
    phrase = readFileSync(file, 'utf8').trim();
  }
  if (!phrase) {
    if (config.walletMnemonicAutoCreate === false) {
      throw new AppError('WALLET_NOT_CONFIGURED', '尚未配置钱包助记词：请设置 WALLET_MNEMONIC 或 WALLET_MNEMONIC_FILE', 503);
    }
    const random = ethers.Wallet.createRandom();
    phrase = random.mnemonic.phrase;
    if (file) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `${phrase}\n`, { encoding: 'utf8', mode: 0o600 });
    } else if (config.dbPath !== ':memory:') {
      throw new AppError('WALLET_NOT_CONFIGURED', '无法确定钱包助记词文件位置，请设置 WALLET_MNEMONIC_FILE', 503);
    }
  }
  phrase = phrase.trim().replace(/\s+/g, ' ');
  try {
    // Validation only. Derivation is deterministic and happens below.
    ethers.HDNodeWallet.fromPhrase(phrase);
  } catch {
    throw new AppError('WALLET_MNEMONIC_INVALID', '钱包助记词格式无效，请检查 WALLET_MNEMONIC 配置', 503);
  }
  return phrase;
}

/**
 * Direct non-custodial gateway: the operator's BIP-39 seed signs payouts and
 * every user gets a deterministic address. Funds sent to user deposit
 * addresses are held by that seed; operators should move them into cold
 * storage according to their own custody policy.
 */
export function createDirectChainGateway(config = {}) {
  const { ethers, HDNodeWallet, TronWeb } = loadLibraries();
  const phrase = getMnemonic(config, ethers);
  const mnemonicFingerprint = createHash('sha256').update(phrase).digest('hex');
  const integrityKey = createHmac('sha256', phrase)
    .update('lumen:deposit-address-integrity:v1').digest('hex');
  const ethRpcUrl = String(config.ethereumRpcUrl || 'https://ethereum-rpc.publicnode.com');
  const tronRpcUrl = String(config.tronRpcUrl || 'https://api.trongrid.io').replace(/\/+$/, '');
  const provider = new ethers.JsonRpcProvider(ethRpcUrl);
  const tronWeb = new TronWeb({ fullHost: tronRpcUrl });
  if (config.tronApiKey && typeof tronWeb.setHeader === 'function') {
    tronWeb.setHeader({ 'TRON-PRO-API-KEY': String(config.tronApiKey) });
  }
  const usdt = {
    ERC20: ethers.getAddress(String(config.usdtErc20Address || '0xdAC17F958D2ee523a2206206994597C13D831ec7')),
    TRC20: String(config.usdtTrc20Address || 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'),
  };
  const erc20Interface = new ethers.Interface(TRANSFER_ABI);
  const transferTopic = erc20Interface.getEvent('Transfer').topicHash;

  function deriveNode(network, index) {
    if (!NETWORK_KEYS.includes(network)) throw new AppError('INVALID_NETWORK', '仅支持 USDT-TRC20 或 USDT-ERC20', 400);
    const height = Number(index);
    if (!Number.isSafeInteger(height) || height < 0 || height > 0x7fffffff) throw new Error('invalid wallet derivation index');
    const coin = network === 'ERC20' ? 60 : 195;
    return HDNodeWallet.fromPhrase(phrase, undefined, `m/44'/${coin}'/0'/0/${height}`);
  }

  function addressFor(network, index) {
    const node = deriveNode(network, index);
    return network === 'ERC20' ? node.address : tronWeb.address.fromHex(node.address);
  }

  async function fetchJson(url, options = {}) {
    let response;
    try {
      response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
    } catch (error) {
      throw new Error(`RPC request failed: ${errorText(error)}`);
    }
    const text = await response.text();
    let payload;
    try { payload = text ? JSON.parse(text) : {}; } catch { payload = {}; }
    if (!response.ok) throw new Error(`RPC HTTP ${response.status}: ${String(payload?.error || text || '').slice(0, 120)}`);
    return payload;
  }

  async function ethRpc(method, params) {
    const payload = await fetchJson(ethRpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    });
    if (payload.error) throw new Error(`Ethereum RPC ${method}: ${payload.error.message || 'error'}`);
    return payload.result;
  }

  async function tronPost(route, body, headers = {}) {
    return fetchJson(`${tronRpcUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  async function head(network) {
    if (network === 'ERC20') return Number(await ethRpc('eth_blockNumber', []));
    const block = await tronWeb.trx.getCurrentBlock();
    return Number(block?.block_header?.raw_data?.number);
  }

  async function scanDeposits({ network, addresses, fromBlock, toBlock, knownKeys = new Set() }) {
    if (!addresses.length) return [];
    if (network === 'ERC20') {
      const addressSet = addresses.map((address) => ethers.zeroPadValue(ethers.getAddress(address), 32));
      const logs = await provider.getLogs({
        address: usdt.ERC20,
        fromBlock: Number(fromBlock),
        toBlock: Number(toBlock),
        topics: [transferTopic, null, addressSet],
      });
      return logs.flatMap((log) => {
        const chainKey = `ERC20:${String(log.transactionHash).toLowerCase()}:${log.index}`;
        if (knownKeys.has(chainKey)) return [];
        let parsed;
        try { parsed = erc20Interface.parseLog(log); } catch { return []; }
        if (!parsed || parsed.name !== 'Transfer') return [];
        return [{
          chainKey,
          txHash: String(log.transactionHash).toLowerCase(),
          logIndex: Number(log.index),
          blockNumber: Number(log.blockNumber),
          from: parsed.args.from,
          to: parsed.args.to,
          units: BigInt(parsed.args.value) * USDT_SCALE,
        }];
      });
    }
    if (network !== 'TRC20') throw new AppError('INVALID_NETWORK', '不支持的链网络', 400);
    const headers = config.tronApiKey ? { 'TRON-PRO-API-KEY': String(config.tronApiKey) } : {};
    const discovered = new Map();
    for (const address of addresses) {
      const url = `${tronRpcUrl}/v1/accounts/${encodeURIComponent(address)}/transactions/trc20?limit=200&only_to=true&contract_address=${encodeURIComponent(usdt.TRC20)}`;
      const payload = await fetchJson(url, { headers });
      if (payload.success === false) throw new Error(`TronGrid: ${payload.error || 'account transaction query failed'}`);
      for (const transfer of payload.data || []) {
        if (transfer.type !== 'Transfer') continue;
        if (String(transfer.to) !== String(address)) continue;
        if (String(transfer.token_info?.address || '').toLowerCase() !== usdt.TRC20.toLowerCase()) continue;
        const decimals = Number(transfer.token_info?.decimals);
        if (decimals !== USDT_DECIMALS) continue;
        const txHash = String(transfer.transaction_id || '').toLowerCase();
        const chainKey = `TRC20:${txHash}:0`;
        if (knownKeys.has(chainKey)) continue;
        // TronGrid's transfer list does not include the block number. The
        // receipt for the transaction supplies it, so confirmations cannot be
        // guessed from a timestamp.
        const info = await tronPost('/wallet/gettransactioninfobyid', { value: txHash }, headers);
        if (!info?.id || !info.blockNumber) continue;
        const blockNumber = Number(info.blockNumber);
        if (blockNumber > Number(toBlock)) continue;
        if (info.receipt?.result && info.receipt.result !== 'SUCCESS') continue;
        discovered.set(chainKey, {
          chainKey,
          txHash,
          logIndex: 0,
          blockNumber,
          from: transfer.from,
          to: transfer.to,
          units: BigInt(transfer.value) * USDT_SCALE,
        });
      }
    }
    return [...discovered.values()];
  }

  async function txStatus(network, txHash, metadata = {}) {
    if (network === 'ERC20') {
      const receipt = await provider.getTransactionReceipt(txHash);
      if (!receipt) return { state: 'pending', confirmations: 0, blockNumber: null };
      const current = Number(await ethRpc('eth_blockNumber', []));
      const confirmations = Math.max(0, current - Number(receipt.blockNumber) + 1);
      if (receipt.status === 0) return { state: 'failed', confirmations, blockNumber: Number(receipt.blockNumber), error: 'EVM 交易执行失败（reverted）' };
      return {
        state: confirmations >= Number(config.ethConfirmations ?? 12) ? 'confirmed' : 'pending',
        confirmations,
        blockNumber: Number(receipt.blockNumber),
      };
    }
    if (network !== 'TRC20') throw new AppError('INVALID_NETWORK', '不支持的链网络', 400);
    const info = await tronWeb.trx.getTransactionInfo(txHash);
    if (!info?.id || !info.blockNumber) return { state: 'pending', confirmations: 0, blockNumber: null };
    const current = Number(await head('TRC20'));
    const confirmations = Math.max(0, current - Number(info.blockNumber) + 1);
    const success = info.receipt?.result === 'SUCCESS' || (info.result === 'SUCCESS' && !info.receipt);
    if (!success) return { state: 'failed', confirmations, blockNumber: Number(info.blockNumber), error: 'TRON 交易执行失败' };
    return {
      state: confirmations >= Number(config.tronConfirmations ?? 19) ? 'confirmed' : 'pending',
      confirmations,
      blockNumber: Number(info.blockNumber),
    };
  }

  async function prepareTransfer({ network, to, amountRaw6 }) {
    const rawAmount = BigInt(amountRaw6);
    if (rawAmount <= 0n) throw new Error('amount must be positive');
    const from = addressFor(network, 0);
    if (network === 'ERC20') {
      const contract = new ethers.Contract(usdt.ERC20, TRANSFER_ABI, provider);
      const data = contract.interface.encodeFunctionData('transfer', [ethers.getAddress(to), rawAmount]);
      const nonce = await provider.getTransactionCount(from, 'pending');
      const fee = await provider.getFeeData();
      let gasLimit;
      try { gasLimit = ((await provider.estimateGas({ from, to: usdt.ERC20, data, value: 0n })) * 120n) / 100n; } catch { gasLimit = 120_000n; }
      const chainId = Number(config.ethereumChainId ?? 1);
      let transaction;
      if (fee.maxFeePerGas != null) {
        transaction = {
          type: 2, chainId, nonce, to: usdt.ERC20, value: 0n, data, gasLimit,
          maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas ?? 0n,
        };
      } else {
        if (fee.gasPrice == null) throw new Error('未能从 Ethereum 节点获取矿工费');
        transaction = { type: 0, chainId, nonce, to: usdt.ERC20, value: 0n, data, gasLimit, gasPrice: fee.gasPrice };
      }
      const wallet = new ethers.Wallet(deriveNode('ERC20', 0).privateKey);
      const rawTx = await wallet.signTransaction(transaction);
      return { txHash: ethers.Transaction.from(rawTx).hash, rawTx };
    }
    if (network !== 'TRC20') throw new AppError('INVALID_NETWORK', '不支持的链网络', 400);
    const ownerHex = deriveNode('TRC20', 0).address;
    const built = await tronWeb.transactionBuilder.triggerSmartContract(
      usdt.TRC20,
      'transfer(address,uint256)',
      { feeLimit: Number(config.tronFeeLimitSun ?? 30_000_000), callValue: 0 },
      [{ type: 'address', value: to }, { type: 'uint256', value: rawAmount.toString() }],
      ownerHex,
    );
    if (!built?.result?.result || !built.transaction) {
      throw new Error(`Tron transaction construction failed: ${built?.result?.message || 'unknown error'}`);
    }
    const signed = await tronWeb.trx.sign(built.transaction, deriveNode('TRC20', 0).privateKey);
    if (!signed?.txID) throw new Error('Tron transaction signing returned no txID');
    return { txHash: signed.txID, rawTx: JSON.stringify(signed) };
  }

  async function broadcastPrepared(network, rawTx) {
    if (network === 'ERC20') {
      const response = await provider.broadcastTransaction(rawTx);
      return { txHash: response.hash || ethers.Transaction.from(rawTx).hash };
    }
    if (network !== 'TRC20') throw new AppError('INVALID_NETWORK', '不支持的链网络', 400);
    const signed = JSON.parse(rawTx);
    const result = await tronWeb.trx.sendRawTransaction(signed);
    if (result?.result === true || result?.code === 'SUCCESS') return { txHash: result.txid || signed.txID };
    const error = new Error(`${result?.code || 'TRON_BROADCAST_FAILED'}: ${result?.message || 'broadcast rejected'}`);
    if (result?.code && /DUP_TRANSACTION/.test(result.code)) error.duplicate = true;
    throw error;
  }

  async function nativeBalance(network) {
    if (network === 'ERC20') {
      const wei = BigInt(await ethRpc('eth_getBalance', [addressFor('ERC20', 0), 'latest']));
      return { symbol: 'ETH', decimals: 18, raw: wei.toString() };
    }
    const sun = await tronWeb.trx.getBalance(addressFor('TRC20', 0));
    return { symbol: 'TRX', decimals: 6, raw: String(sun ?? 0) };
  }

  return {
    kind: 'direct-onchain',
    mnemonicFingerprint,
    integrityKey,
    addressFor,
    head,
    scanDeposits,
    txStatus,
    prepareTransfer,
    broadcastPrepared,
    nativeBalance,
    close() { try { provider.destroy(); } catch { /* noop */ } },
  };
}

export function initWalletSchema(db) {
  const addColumn = (table, column, definition) => {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
    if (!columns.has(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  };
  addColumn('deposit_orders', 'source', "TEXT NOT NULL DEFAULT 'manual'");
  addColumn('deposit_orders', 'chain_tx_hash', 'TEXT');
  addColumn('deposit_orders', 'chain_key', 'TEXT');
  addColumn('deposit_orders', 'log_index', 'INTEGER');
  addColumn('deposit_orders', 'block_number', 'INTEGER');
  addColumn('deposit_orders', 'confirmations', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('deposit_orders', 'from_address', 'TEXT');
  addColumn('deposit_orders', 'credited_at', 'INTEGER');
  addColumn('withdrawal_orders', 'chain_status', 'TEXT');
  addColumn('withdrawal_orders', 'confirmations', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('withdrawal_orders', 'broadcast_at', 'INTEGER');
  addColumn('withdrawal_orders', 'confirmed_at', 'INTEGER');
  addColumn('withdrawal_orders', 'last_error', 'TEXT');
  addColumn('withdrawal_orders', 'raw_tx', 'TEXT');
  addColumn('withdrawal_orders', 'block_number', 'INTEGER');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS deposit_orders_chain_key_unique
      ON deposit_orders(chain_key) WHERE chain_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS wallet_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wallet_deposit_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      network TEXT NOT NULL CHECK (network IN ('TRC20', 'ERC20')),
      address TEXT NOT NULL,
      derivation_index INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      integrity_tag TEXT,
      address_source TEXT NOT NULL DEFAULT 'derived',
      UNIQUE (user_id, network),
      UNIQUE (network, address)
    );
    CREATE INDEX IF NOT EXISTS wallet_deposit_addresses_user ON wallet_deposit_addresses(user_id);
    CREATE TABLE IF NOT EXISTS wallet_chain_state (
      network TEXT PRIMARY KEY,
      last_block INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      last_error TEXT
    );
  `);
  addColumn('wallet_deposit_addresses', 'integrity_tag', 'TEXT');
  addColumn('wallet_deposit_addresses', 'address_source', "TEXT NOT NULL DEFAULT 'derived'");
}

function networkDefinitions(config = {}) {
  return {
    TRC20: {
      network: 'TRC20', asset: 'USDT', label: 'Tether USDT · TRON', chain: 'TRON',
      confirmations: Number(config.tronConfirmations ?? 19),
      minDeposit: 20, minWithdrawal: 20, withdrawalFee: Number(config.walletWithdrawalFee ?? 1),
    },
    ERC20: {
      network: 'ERC20', asset: 'USDT', label: 'Tether USDT · Ethereum', chain: 'Ethereum',
      confirmations: Number(config.ethConfirmations ?? 12),
      minDeposit: 20, minWithdrawal: 20, withdrawalFee: Number(config.walletWithdrawalFee ?? 1),
    },
  };
}

export class ChainWalletService {
  constructor({ db, config, gateway = null }) {
    this.db = db;
    this.config = config;
    this.mode = config.walletMode || (config.legacyFixtures ? 'ledger' : 'onchain');
    this.enabled = this.mode === 'onchain';
    this.gateway = gateway;
    this.pollMs = Math.max(0, Number(config.walletConfirmPollMs ?? 30_000) || 0);
    this.timer = null;
    this.ticking = false;
    this.inFlight = new Set();
    this.runtime = Object.fromEntries(NETWORK_KEYS.map((network) => [network, {
      online: null, lastCheckedAt: null, lastSyncedAt: null, lastError: null, height: null,
    }]));
    this.lastSyncedAt = null;
    initWalletSchema(db);
    if (!this.enabled) return;
    if (!this.gateway) this.gateway = createDirectChainGateway(config);
    this._assertMnemonic();
    this.integrityKey = this.gateway.integrityKey || this.gateway.mnemonicFingerprint;
    this._ensureDepositAddressIntegrity();
    this._recoverInterruptedStates();
  }

  _assertMnemonic() {
    const fingerprint = this.gateway.mnemonicFingerprint;
    if (!fingerprint) throw new AppError('WALLET_GATEWAY_INVALID', '链上钱包通道缺少必需的助记词指纹', 503);
    const current = this.db.prepare("SELECT value FROM wallet_meta WHERE key = 'wallet_fingerprint'").get();
    if (current && current.value !== fingerprint) {
      throw new AppError('WALLET_KEY_MISMATCH', '当前钱包助记词与数据库中已生成的充值地址不匹配，已拒绝启动。请恢复原助记词或使用新数据库。', 503);
    }
    if (!current) {
      this.db.prepare("INSERT INTO wallet_meta (key, value, updated_at) VALUES ('wallet_fingerprint', ?, ?)")
        .run(fingerprint, Date.now());
    }
  }

  _addressTag(userId, network, address) {
    return createHmac('sha256', this.integrityKey)
      .update(`deposit-address:v1:${Number(userId)}:${network}:${address}`).digest('hex');
  }

  _addressTagMatches(row) {
    if (!row || !row.integrity_tag) return false;
    const expected = this._addressTag(row.user_id, row.network, row.address);
    const actual = String(row.integrity_tag);
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8'));
  }

  _assertAddressIntegrity(row) {
    if (!this._addressTagMatches(row)) {
      throw new AppError(
        'DEPOSIT_ADDRESS_TAMPERED',
        '充值地址完整性校验未通过，已暂停相关链上入账。请管理员在后台核对并重新设置地址。',
        409,
      );
    }
    return row;
  }

  _ensureDepositAddressIntegrity() {
    const marker = this.db.prepare("SELECT value FROM wallet_meta WHERE key = 'deposit_address_integrity'").get();
    if (marker?.value === 'v1') return;
    const rows = this.db.prepare('SELECT * FROM wallet_deposit_addresses').all();
    const update = this.db.prepare('UPDATE wallet_deposit_addresses SET integrity_tag = ? WHERE id = ?');
    for (const row of rows) update.run(this._addressTag(row.user_id, row.network, row.address), row.id);
    this.db.prepare(
      `INSERT INTO wallet_meta (key, value, updated_at) VALUES ('deposit_address_integrity', 'v1', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(Date.now());
  }

  _recoverInterruptedStates() {
    // A crash after setting `signing` but before the signed transaction was
    // persisted can be retried by an admin; no money has moved yet.
    this.db.prepare(
      "UPDATE withdrawal_orders SET chain_status = 'failed', last_error = COALESCE(last_error, '服务中断，尚未生成链上交易') WHERE chain_status = 'signing' AND status IN ('reviewed', 'paid')",
    ).run();
  }

  get active() {
    return this.enabled;
  }

  start() {
    if (!this.enabled || this.pollMs <= 0 || this.timer) return;
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, this.pollMs);
    this.timer.unref?.();
    this.tick().catch(() => {});
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Let an in-flight tick settle before the DB is closed.
    for (let count = 0; count < 30 && this.ticking; count += 1) await sleep(50);
    try { this.gateway?.close?.(); } catch { /* noop */ }
  }

  status() {
    const nets = networkDefinitions(this.config);
    const networks = Object.fromEntries(NETWORK_KEYS.map((key) => [key, {
      ...nets[key], ...this.runtime[key],
    }]));
    return {
      mode: this.mode,
      enabled: this.enabled,
      connected: this.enabled && NETWORK_KEYS.some((network) => this.runtime[network].online === true),
      networks,
      lastSyncedAt: this.lastSyncedAt,
      pollMs: this.pollMs,
    };
  }

  getDepositAddress(userId, network) {
    if (!this.enabled) throw new AppError('WALLET_NOT_ONCHAIN', '当前不是链上钱包模式', 409);
    if (!NETWORK_KEYS.includes(network)) throw new AppError('INVALID_NETWORK', '仅支持 USDT-TRC20 或 USDT-ERC20', 400);
    const existing = this.db.prepare('SELECT * FROM wallet_deposit_addresses WHERE user_id = ? AND network = ?').get(userId, network);
    if (existing) return this._assertAddressIntegrity(existing).address;
    const address = this.gateway.addressFor(network, userId);
    const tag = this._addressTag(userId, network, address);
    try {
      this.db.prepare(
        `INSERT INTO wallet_deposit_addresses
           (user_id, network, address, derivation_index, created_at, integrity_tag, address_source)
         VALUES (?, ?, ?, ?, ?, ?, 'derived')`,
      ).run(userId, network, address, userId, Date.now(), tag);
    } catch (error) {
      const raced = this.db.prepare('SELECT * FROM wallet_deposit_addresses WHERE user_id = ? AND network = ?').get(userId, network);
      if (raced) return this._assertAddressIntegrity(raced).address;
      throw error;
    }
    return address;
  }

  adminDepositAddresses(userId) {
    if (!this.enabled) return [];
    return NETWORK_KEYS.map((network) => {
      const row = this.db.prepare(
        'SELECT * FROM wallet_deposit_addresses WHERE user_id = ? AND network = ?',
      ).get(userId, network);
      if (!row) {
        return {
          network, address: null, addressSource: null, derivationIndex: null,
          createdAt: null, status: 'missing', integrity: 'missing',
        };
      }
      const intact = this._addressTagMatches(row);
      return {
        network,
        address: row.address,
        addressSource: row.address_source || 'derived',
        derivationIndex: row.derivation_index,
        createdAt: row.created_at,
        status: intact ? 'verified' : 'tampered',
        integrity: intact ? 'verified' : 'tampered',
      };
    });
  }

  setDepositAddressByAdmin({ admin, userId, network, address = '', reason = '', req = null } = {}) {
    if (!this.enabled) throw new AppError('WALLET_NOT_ONCHAIN', '当前不是链上钱包模式', 409);
    if (!NETWORK_KEYS.includes(network)) throw new AppError('INVALID_NETWORK', '仅支持 USDT-TRC20 或 USDT-ERC20', 400);
    const targetId = Number(userId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0) throw new AppError('BAD_REQUEST', '用户编号无效', 400);
    const target = this.db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetId);
    if (!target) throw notFound('用户不存在');
    const why = String(reason || '').trim();
    if (why.length < 2) throw new AppError('REASON_REQUIRED', '请填写修改充值地址的原因（至少 2 个字）', 400);
    const raw = String(address ?? '').trim();
    const source = raw ? 'admin' : 'derived';
    const nextAddress = raw ? validAddress(network, raw) : this.gateway.addressFor(network, targetId);
    const collision = this.db.prepare(
      `SELECT user_id FROM wallet_deposit_addresses
       WHERE network = ? AND lower(address) = lower(?) AND user_id != ? LIMIT 1`,
    ).get(network, nextAddress, targetId);
    if (collision) throw new AppError('ADDRESS_IN_USE', '该充值地址已绑定到其他账户，不能重复使用', 409);
    const now = Date.now();
    const tag = this._addressTag(targetId, network, nextAddress);
    return withTransaction(this.db, () => {
      const before = this.db.prepare(
        'SELECT * FROM wallet_deposit_addresses WHERE user_id = ? AND network = ?',
      ).get(targetId, network);
      if (before) {
        this.db.prepare(
          `UPDATE wallet_deposit_addresses
           SET address = ?, integrity_tag = ?, address_source = ?
           WHERE id = ?`,
        ).run(nextAddress, tag, source, before.id);
      } else {
        this.db.prepare(
          `INSERT INTO wallet_deposit_addresses
             (user_id, network, address, derivation_index, created_at, integrity_tag, address_source)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(targetId, network, nextAddress, source === 'derived' ? targetId : -1, now, tag, source);
      }
      recordAudit(this.db, {
        actor: admin || null,
        actorUsername: admin?.username || 'system',
        action: 'user.deposit_address_updated',
        outcome: 'success',
        targetType: 'user',
        targetId,
        summary: `修改 @${target.username} 的 ${network} 充值地址（${source === 'derived' ? '恢复派生地址' : '手动设置'}）`,
        detail: {
          targetUsername: target.username,
          network,
          oldAddress: before?.address ?? null,
          newAddress: nextAddress,
          addressSource: source,
          reason: why,
        },
        req,
      });
      return {
        userId: targetId,
        network,
        oldAddress: before?.address ?? null,
        address: nextAddress,
        addressSource: source,
        integrity: 'verified',
      };
    });
  }

  decorateOverview(overview, userId) {
    if (!this.enabled) return overview;
    const nets = networkDefinitions(this.config);
    return {
      ...overview,
      walletMode: this.mode,
      sandboxNotice: null,
      networks: NETWORK_KEYS.map((network) => ({
        ...nets[network],
        depositAddress: this.getDepositAddress(userId, network),
        addressIntegrity: 'verified',
        minDeposit: overview.rules.depositMin,
        minWithdrawal: overview.rules.withdrawalMin,
        withdrawalFee: overview.rules.withdrawalFee,
      })),
    };
  }

  _state(network) {
    return this.db.prepare('SELECT * FROM wallet_chain_state WHERE network = ?').get(network) || null;
  }

  _setState(network, { lastBlock, lastError = null }, now = Date.now()) {
    this.db.prepare(
      `INSERT INTO wallet_chain_state (network, last_block, updated_at, last_error) VALUES (?, ?, ?, ?)
       ON CONFLICT(network) DO UPDATE SET last_block = excluded.last_block, updated_at = excluded.updated_at, last_error = excluded.last_error`,
    ).run(network, lastBlock, now, lastError);
  }

  _markRuntime(network, patch) {
    this.runtime[network] = { ...this.runtime[network], ...patch };
  }

  async tick() {
    if (!this.enabled || this.ticking) return;
    this.ticking = true;
    try {
      for (const network of NETWORK_KEYS) {
        try {
          await this.syncNetwork(network);
        } catch (error) {
          const text = errorText(error);
          this._markRuntime(network, { online: false, lastCheckedAt: Date.now(), lastError: text });
          const prior = this._state(network);
          if (prior) this._setState(network, { lastBlock: prior.last_block, lastError: text });
          console.error(`[wallet:${network}] sync failed: ${text}`);
        }
      }
      try {
        await this.syncPendingWithdrawals();
      } catch (error) {
        console.error('[wallet] withdrawal confirmation scan failed:', errorText(error));
      }
      this.lastSyncedAt = Date.now();
    } finally {
      this.ticking = false;
    }
  }

  async syncNetwork(network) {
    const previous = this._state(network);
    const head = Number(await this.gateway.head(network));
    if (!Number.isFinite(head) || head <= 0) throw new Error('RPC 返回了无效的区块高度');
    const confirmations = Number(this.config[network === 'ERC20' ? 'ethConfirmations' : 'tronConfirmations'] ?? (network === 'ERC20' ? 12 : 19));
    const safe = Math.max(0, head - confirmations + 1);
    const now = Date.now();
    if (!previous) {
      // Start with a short reorg-safe lookback. Tron is scanned from its API
      // and still checks block numbers / confirmations for every transfer.
      const lookback = Math.max(0, Number(this.config.walletStartLookback ?? 200));
      this._setState(network, { lastBlock: Math.max(0, safe - lookback - 1) }, now);
    }
    let last = this._state(network).last_block;
    const maxRange = Math.max(1, Number(this.config.walletMaxBlockRange ?? 200));
    const known = new Set(
      this.db.prepare('SELECT chain_key FROM deposit_orders WHERE chain_key IS NOT NULL AND network = ?').all(network).map((row) => row.chain_key),
    );
    const addressRows = this.db.prepare('SELECT * FROM wallet_deposit_addresses WHERE network = ?').all(network);
    const ownerByAddress = new Map();
    for (const row of addressRows) {
      this._assertAddressIntegrity(row);
      ownerByAddress.set(network === 'ERC20' ? row.address.toLowerCase() : row.address, row.user_id);
    }
    let cycles = 0;
    while (last < safe && cycles < 20) {
      const toBlock = Math.min(safe, last + maxRange);
      if (addressRows.length) {
        const logs = await this.gateway.scanDeposits({
          network, addresses: addressRows.map((row) => row.address),
          fromBlock: last + 1, toBlock, knownKeys: known,
        });
        for (const log of logs) {
          const owner = ownerByAddress.get(network === 'ERC20' ? String(log.to).toLowerCase() : String(log.to));
          if (!owner) continue;
          if (known.has(log.chainKey)) continue;
          const inserted = this._creditChainDeposit({
            userId: owner, network, log, confirmations,
          });
          if (inserted) known.add(log.chainKey);
        }
      }
      last = toBlock;
      cycles += 1;
      this._setState(network, { lastBlock: last, lastError: null }, Date.now());
    }
    this._markRuntime(network, {
      online: true, lastCheckedAt: now, lastSyncedAt: Date.now(), lastError: null, height: head,
    });
  }

  _creditChainDeposit({ userId, network, log, confirmations }) {
    if (!(log.units > 0n)) return false;
    if (!Number.isFinite(Number(log.blockNumber))) return false;
    const now = Date.now();
    try {
      const inserted = withTransaction(this.db, () => {
        if (this.db.prepare('SELECT id FROM deposit_orders WHERE chain_key = ?').get(log.chainKey)) return false;
        const user = this.db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
        if (!user) return false;
        const address = this.getDepositAddress(userId, network);
        const composite = `chain:${log.chainKey}`;
        const ref = reference('DEP');
        const result = this.db.prepare(
          `INSERT INTO deposit_orders
             (reference, user_id, network, address, amount, tx_hash, status, review_reason,
              reviewed_username, reviewed_at, created_at, source, chain_tx_hash, chain_key,
              log_index, block_number, confirmations, from_address, credited_at)
           VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, 'on-chain', ?, ?, 'chain', ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          ref, userId, network, address, Number(log.units), composite,
          `链上充值已确认 · ${confirmations} 次确认 · ${String(log.txHash).slice(0, 12)}…`,
          now, now, String(log.txHash), log.chainKey, log.logIndex ?? 0,
          Number(log.blockNumber), confirmations, log.from || '', now,
        );
        const depositId = Number(result.lastInsertRowid);
        changeBalance(this.db, userId, 'USDT', Number(log.units), 0);
        const after = getBalance(this.db, userId, 'USDT').available;
        const ledgerId = writeLedger(this.db, {
          userId, asset: 'USDT', kind: 'deposit', amount: Number(log.units), balanceAfter: after,
          refId: depositId, note: `链上充值入账 · ${network} · ${String(log.txHash).slice(0, 14)}…`, createdAt: now,
        });
        this.db.prepare('UPDATE deposit_orders SET ledger_id = ? WHERE id = ?').run(ledgerId, depositId);
        creditReferralBonuses(this.db, { userId, depositId, amount: Number(log.units), now });
        return true;
      });
      return inserted;
    } catch (error) {
      if (/UNIQUE constraint failed/.test(String(error?.message || ''))) return false;
      throw error;
    }
  }

  _withdrawalRow(id) {
    const row = this.db.prepare(
      `SELECT w.*, u.username, u.display_name FROM withdrawal_orders w
       JOIN users u ON u.id = w.user_id WHERE w.id = ?`,
    ).get(id);
    if (!row) throw notFound('提现单不存在');
    return row;
  }

  _audit(actor, action, outcome, summary, detail, req = null) {
    recordAudit(this.db, {
      actor: actor || null, actorUsername: actor ? actor.username : 'system', action, outcome,
      targetType: 'withdrawal', targetId: detail?.id, summary, detail, req,
    });
  }

  async payWithdrawal({ admin, id, reason: rawReason = '', req = null }) {
    if (!this.enabled) throw new AppError('WALLET_NOT_ONCHAIN', '当前不是链上钱包模式', 409);
    const key = Number(id);
    if (this.inFlight.has(key)) throw new AppError('WITHDRAWAL_BUSY', '该提现单正在处理，请稍后刷新查看', 409);
    this.inFlight.add(key);
    const initial = this._withdrawalRow(key);
    if (initial.status === 'paid') return publicWithdrawal(initial);
    try {
      let row = initial;
      if (row.status === 'pending') {
        reviewWithdrawal(this.db, {
          admin, id: row.id, decision: 'approve', req,
          reason: String(rawReason || '').trim() || '审核通过，进入链上出款',
        });
        row = this._withdrawalRow(row.id);
      }
      if (row.status !== 'reviewed') throw new AppError('INVALID_STATE', '该提现单已处理，不能再次发起链上出款', 409);
      if (row.method !== 'wallet' || !NETWORK_KEYS.includes(row.network)) {
        throw new AppError('PAYOUT_METHOD_UNAVAILABLE', '当前已接入 USDT 链上钱包，仅支持 TRC20 / ERC20 地址提现', 400);
      }
      if (row.chain_status === 'pending_confirmation') return publicWithdrawal(row);
      if (row.chain_status === 'broadcast_pending' && row.raw_tx) {
        // The signed transaction was persisted before a previous broadcast
        // attempt was interrupted. Never sign a second competing transaction.
        return await this._broadcastExisting(row, admin, req);
      }
      if (row.raw_tx && row.chain_status === 'broadcast_failed') {
        return await this._broadcastExisting(row, admin, req);
      }
      if (['signing', 'confirmed'].includes(row.chain_status)) {
        if (row.chain_status === 'confirmed') return publicWithdrawal(row);
        throw new AppError('WITHDRAWAL_BUSY', '该提现单正处理中，请稍后刷新查看', 409);
      }
      this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'signing', last_error = NULL WHERE id = ? AND status = 'reviewed'").run(row.id);
      let prepared;
      try {
        const raw6 = BigInt(row.net_amount) / USDT_SCALE;
        if (raw6 * USDT_SCALE !== BigInt(row.net_amount)) throw new Error('提现金额超出 USDT 链上 6 位小数精度');
        prepared = await this.gateway.prepareTransfer({
          network: row.network, to: row.address, amountRaw6: raw6, orderId: row.id,
        });
        if (!prepared?.txHash || !prepared?.rawTx) throw new Error('签名服务未返回交易');
      } catch (error) {
        const text = errorText(error);
        this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'failed', last_error = ? WHERE id = ?").run(text, row.id);
        this._audit(admin, 'withdrawal.broadcast', 'failure', `提现单 ${row.reference} 链上出款准备失败`, {
          id: row.id, reference: row.reference, network: row.network, error: text,
        }, req);
        throw new AppError('CHAIN_PAYOUT_PREPARE_FAILED', `链上出款准备失败：${text}`, 502);
      }
      this.db.prepare(
        `UPDATE withdrawal_orders SET chain_status = 'broadcast_pending', tx_hash = ?, raw_tx = ?, last_error = NULL,
                 paid_by = ?, paid_username = ?, paid_at = NULL
         WHERE id = ? AND status = 'reviewed'`,
      ).run(prepared.txHash, prepared.rawTx, admin.id, admin.username, row.id);
      return await this._broadcastExisting(this._withdrawalRow(row.id), admin, req, prepared.txHash);
    } finally {
      this.inFlight.delete(key);
    }
  }

  async _broadcastExisting(row, admin, req = null, knownHash = null) {
    let broadcast;
    try {
      if (row.chain_status === 'broadcast_pending' || row.chain_status === 'broadcast_failed') {
        // Resubmitting the exact same signed transaction is idempotent: the
        // node either accepts it or reports that the hash already exists. We
        // must try again even after a hard broadcast failure, because the
        // previous request may have been rejected before reaching any node
        // (and a node's "unknown transaction" is indistinguishable from one
        // that is still waiting in the mempool).
        broadcast = await this.gateway.broadcastPrepared(row.network, row.raw_tx);
      } else if (row.chain_status === 'pending_confirmation') {
        return publicWithdrawal(row);
      } else {
        throw new AppError('INVALID_STATE', '当前提现单没有可广播的已签名交易', 409);
      }
    } catch (error) {
      if (!alreadyBroadcastError(error)) {
        const text = errorText(error);
        if (row.chain_status === 'broadcast_pending' || row.chain_status === 'broadcast_failed') {
          this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'broadcast_failed', last_error = ? WHERE id = ?").run(text, row.id);
        } else if (!row.raw_tx) {
          this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'failed', last_error = ? WHERE id = ?").run(text, row.id);
        }
        this._audit(admin, 'withdrawal.broadcast', 'failure', `提现单 ${row.reference} 链上广播失败`, {
          id: row.id, reference: row.reference, network: row.network, error: text,
        }, req);
        throw new AppError('CHAIN_BROADCAST_FAILED', `链上广播失败：${text}`, 502);
      }
    }
    const txHash = broadcast?.txHash || row.tx_hash || knownHash;
    const now = Date.now();
    this.db.prepare(
      `UPDATE withdrawal_orders SET chain_status = 'pending_confirmation', tx_hash = ?, broadcast_at = COALESCE(broadcast_at, ?),
              paid_by = ?, paid_username = ?, last_error = NULL, confirmations = 0 WHERE id = ?`,
    ).run(txHash, now, admin.id, admin.username, row.id);
    this._audit(admin, 'withdrawal.broadcast', 'success', `提现单 ${row.reference} 已广播，等待链上确认`, {
      id: row.id, reference: row.reference, userId: row.user_id, username: row.username,
      amount: fromUnits(row.amount), fee: fromUnits(row.fee), netAmount: fromUnits(row.net_amount),
      network: row.network, address: row.address, txHash,
    }, req);
    return publicWithdrawal(this._withdrawalRow(row.id));
  }

  async syncPendingWithdrawals() {
    const rows = this.db.prepare(
      "SELECT * FROM withdrawal_orders WHERE status = 'reviewed' AND chain_status IN ('pending_confirmation', 'broadcast_pending') ORDER BY id ASC LIMIT 50",
    ).all();
    for (const row of rows) {
      try {
        if (row.chain_status === 'broadcast_pending' && row.raw_tx) {
          try {
            await this.gateway.broadcastPrepared(row.network, row.raw_tx);
          } catch (error) {
            if (!alreadyBroadcastError(error)) {
              this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'broadcast_failed', last_error = ? WHERE id = ? AND chain_status = 'broadcast_pending'")
                .run(errorText(error), row.id);
              continue;
            }
          }
          this.db.prepare("UPDATE withdrawal_orders SET chain_status = 'pending_confirmation', broadcast_at = COALESCE(broadcast_at, ?) WHERE id = ? AND chain_status = 'broadcast_pending'")
            .run(Date.now(), row.id);
        }
        const result = await this.gateway.txStatus(row.network, row.tx_hash);
        if (!result || result.state === 'pending') {
          this.db.prepare("UPDATE withdrawal_orders SET confirmations = ? WHERE id = ? AND chain_status = 'pending_confirmation'")
            .run(Number(result?.confirmations || 0), row.id);
          continue;
        }
        if (result.state === 'confirmed') {
          this._settleConfirmed(row, result);
        } else if (result.state === 'failed') {
          this._refundFailed(row, result);
        }
      } catch (error) {
        this.db.prepare("UPDATE withdrawal_orders SET last_error = ? WHERE id = ? AND status = 'reviewed'")
          .run(errorText(error), row.id);
      }
    }
  }

  _settleConfirmed(row, result) {
    const now = Date.now();
    const changed = withTransaction(this.db, () => {
      const fresh = this.db.prepare('SELECT * FROM withdrawal_orders WHERE id = ?').get(row.id);
      if (!fresh || fresh.status !== 'reviewed' || fresh.chain_status !== 'pending_confirmation') return false;
      changeBalance(this.db, fresh.user_id, 'USDT', 0, -fresh.amount);
      const balance = getBalance(this.db, fresh.user_id, 'USDT');
      writeLedger(this.db, {
        userId: fresh.user_id, asset: 'USDT', kind: 'withdrawal', amount: -fresh.amount,
        balanceAfter: balance.available, refId: fresh.id,
        note: `链上提现已完成 · ${fresh.network} · ${String(fresh.tx_hash).slice(0, 14)}… · 手续费 ${fromUnits(fresh.fee)} USDT`,
        createdAt: now,
      });
      this.db.prepare(
        `UPDATE withdrawal_orders SET status = 'paid', chain_status = 'confirmed', confirmations = ?, block_number = ?,
                paid_at = ?, confirmed_at = ?, last_error = NULL WHERE id = ?`,
      ).run(Number(result.confirmations), Number(result.blockNumber ?? 0), now, now, fresh.id);
      return true;
    });
    if (changed) {
      recordAudit(this.db, {
        actorUsername: 'system', action: 'withdrawal.paid', targetType: 'withdrawal', targetId: row.id,
        summary: `链上确认完成提现单 ${row.reference}`,
        detail: { id: row.id, reference: row.reference, userId: row.user_id, txHash: row.tx_hash, network: row.network, confirmations: result.confirmations, mode: 'onchain' },
      });
    }
  }

  _refundFailed(row, result) {
    const now = Date.now();
    const reason = String(result.error || '链上交易执行失败').slice(0, 240);
    const changed = withTransaction(this.db, () => {
      const fresh = this.db.prepare('SELECT * FROM withdrawal_orders WHERE id = ?').get(row.id);
      if (!fresh || fresh.status !== 'reviewed' || fresh.chain_status !== 'pending_confirmation') return false;
      changeBalance(this.db, fresh.user_id, 'USDT', fresh.amount, -fresh.amount);
      const balance = getBalance(this.db, fresh.user_id, 'USDT');
      writeLedger(this.db, {
        userId: fresh.user_id, asset: 'USDT', kind: 'withdrawal_refund', amount: fresh.amount,
        balanceAfter: balance.available, refId: fresh.id,
        note: '链上交易执行失败，冻结资金已退回可用余额', createdAt: now,
      });
      this.db.prepare(
        `UPDATE withdrawal_orders SET status = 'rejected', chain_status = 'failed', confirmations = ?, block_number = ?,
                last_error = ?, confirmed_at = ? WHERE id = ?`,
      ).run(Number(result.confirmations || 0), Number(result.blockNumber ?? 0), reason, now, fresh.id);
      return true;
    });
    if (changed) {
      recordAudit(this.db, {
        actorUsername: 'system', action: 'withdrawal.chain_failed', outcome: 'failure', targetType: 'withdrawal', targetId: row.id,
        summary: `链上交易失败，已退回提现单 ${row.reference} 的冻结资金`,
        detail: { id: row.id, reference: row.reference, userId: row.user_id, txHash: row.tx_hash, error: reason },
      });
    }
  }
}
