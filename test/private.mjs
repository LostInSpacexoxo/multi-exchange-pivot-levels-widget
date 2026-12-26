import { randomBytes } from 'node:crypto';
export function credentials(exchange) {
  const prefix = exchange.toUpperCase();
  process.env[`${prefix}_API_KEY`] = randomBytes(12).toString('hex');
  process.env[`${prefix}_API_SECRET`] = randomBytes(32).toString('base64');
  process.env[`${prefix}_PASSPHRASE`] = randomBytes(12).toString('hex');
  process.env.HTX_ACCOUNT_ID = '1';
  process.env.HYPERLIQUID_PRIVATE_KEY = `0x${randomBytes(32).toString('hex')}`;
}
