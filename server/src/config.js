import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..', '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DEFAULT_DB_PATH = path.join(ROOT, 'data', 'sandbox.db');

export function loadConfig(overrides = {}) {
  const port = overrides.port ?? Number(process.env.PORT || 4317);
  const host = overrides.host ?? process.env.HOST ?? '127.0.0.1';
  const tickValue = overrides.tickMs ?? (process.env.TICK_MS === undefined ? 2500 : Number(process.env.TICK_MS));
  const dbPath = overrides.dbPath ?? process.env.DB_PATH ?? DEFAULT_DB_PATH;
  // Environment opt-in lets the historical browser suites run against their
  // original seeded fixtures. Normal launches stay on the production-shaped
  // zero-balance + on-chain wallet path.
  const legacyFixtures = process.env.NODE_ENV !== 'production'
    && (overrides.legacyFixtures === true
      || process.env.LEGACY_FIXTURES === '1'
      || process.env.LEGACY_FIXTURES === 'true');
  const mnemonicFile = overrides.walletMnemonicFile ?? process.env.WALLET_MNEMONIC_FILE
    ?? (dbPath !== ':memory:' ? path.join(path.dirname(dbPath), 'wallet.mnemonic') : '');
  const autoCreateEnv = process.env.WALLET_MNEMONIC_AUTO_CREATE;
  const walletMnemonicAutoCreate = overrides.walletMnemonicAutoCreate
    ?? (autoCreateEnv === undefined ? true : autoCreateEnv !== '0' && autoCreateEnv !== 'false');
  return {
    port,
    host,
    dbPath,
    tickMs: overrides.tickMs === 0 || process.env.TICK_MS === '0' ? 0 : Math.max(100, tickValue),
    liveData: overrides.liveData ?? process.env.LIVE_DATA !== '0',
    refreshMs: Math.max(5000, Number(overrides.refreshMs ?? process.env.REFRESH_MS ?? 30_000) || 30_000),
    realtimeRefreshMs: Math.max(5000, Number(overrides.realtimeRefreshMs ?? process.env.REALTIME_REFRESH_MS ?? 15_000) || 15_000),
    candleRefreshMs: Math.max(15000, Number(overrides.candleRefreshMs ?? process.env.CANDLE_REFRESH_MS ?? 30_000) || 30_000),
    sessionDays: 7,
    demoUsername: 'demo',
    demoPassword: 'Demo1234!',
    adminInitialPassword: overrides.adminInitialPassword ?? process.env.ADMIN_INITIAL_PASSWORD ?? 'Admin1234!',
    adminSessionHours: Number(overrides.adminSessionHours ?? process.env.ADMIN_SESSION_HOURS ?? 8),
    adminIdleMinutes: Number(overrides.adminIdleMinutes ?? process.env.ADMIN_IDLE_MINUTES ?? 30),
    fundingDualReviewThreshold: Number(overrides.fundingDualReviewThreshold ?? process.env.FUNDING_DUAL_REVIEW_THRESHOLD ?? 1000),
    fundingWithdrawalFee: Number(overrides.fundingWithdrawalFee ?? process.env.FUNDING_WITHDRAWAL_FEE ?? 1),
    // Only automated legacy tests opt into the old demo account, welcome
    // bonus, manual funding and old fixed withdrawal fee. The production
    // default is a wallet backed by real USDT on TRON or Ethereum.
    legacyFixtures,
    walletMode: overrides.walletMode ?? process.env.WALLET_MODE ?? (legacyFixtures ? 'ledger' : 'onchain'),
    walletMnemonic: overrides.walletMnemonic ?? process.env.WALLET_MNEMONIC ?? '',
    walletMnemonicFile: mnemonicFile,
    walletMnemonicAutoCreate,
    ethereumRpcUrl: overrides.ethereumRpcUrl ?? process.env.ETHEREUM_RPC_URL ?? 'https://ethereum-rpc.publicnode.com',
    tronRpcUrl: overrides.tronRpcUrl ?? process.env.TRON_RPC_URL ?? 'https://api.trongrid.io',
    tronApiKey: overrides.tronApiKey ?? process.env.TRON_API_KEY ?? '',
    ethereumChainId: Number(overrides.ethereumChainId ?? process.env.ETHEREUM_CHAIN_ID ?? 1),
    ethConfirmations: Math.max(1, Number(overrides.ethConfirmations ?? process.env.ETH_CONFIRMATIONS ?? 12)),
    tronConfirmations: Math.max(1, Number(overrides.tronConfirmations ?? process.env.TRON_CONFIRMATIONS ?? 19)),
    walletConfirmPollMs: Math.max(0, Number(overrides.walletConfirmPollMs ?? process.env.WALLET_CONFIRM_POLL_MS ?? 15_000)),
    walletStartLookback: Math.max(0, Number(overrides.walletStartLookback ?? process.env.WALLET_START_LOOKBACK ?? 200)),
    walletMaxBlockRange: Math.max(1, Number(overrides.walletMaxBlockRange ?? process.env.WALLET_MAX_BLOCK_RANGE ?? 200)),
    walletWithdrawalFee: Number(overrides.walletWithdrawalFee ?? process.env.WALLET_WITHDRAWAL_FEE ?? 1),
    usdtErc20Address: overrides.usdtErc20Address ?? process.env.USDT_ERC20_ADDRESS ?? '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    usdtTrc20Address: overrides.usdtTrc20Address ?? process.env.USDT_TRC20_ADDRESS ?? 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    tronFeeLimitSun: Number(overrides.tronFeeLimitSun ?? process.env.TRON_FEE_LIMIT_SUN ?? 30_000_000),
  };
}

export const SANDBOX = Object.freeze({
  welcomeUnits: 25_000 * 100_000_000,
  feeBps: 10,
  demoOnly: true,
});
