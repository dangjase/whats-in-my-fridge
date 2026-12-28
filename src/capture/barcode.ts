type Format = 'upc_a' | 'upc_e' | 'ean13' | 'ean8' | 'qr';
export const barcodeTypes: Format[] = ['upc_a', 'upc_e', 'ean13', 'ean8', 'qr'];

export type ScanEvent = { type: string; data: string };
export type ScanResult = { kind: 'unsupported' } | { kind: 'product'; gtin: string; name: string | null };

// The sixth payload digit tells us where zeros were suppressed. The last
// digit is the checksum of the expanded UPC-A, not an EAN-8 check digit.
function expandUpcE(value: string) {
  if (!/^[01]\d{7}$/.test(value)) return null;
  const marker = value.charAt(6);
  const check = value.charAt(7);
  if (marker <= '2') return value.slice(0, 3) + marker + '0000' + value.slice(3, 6) + check;
  if (marker === '3') return value.slice(0, 4) + '00000' + value.slice(4, 6) + check;
  if (marker === '4') return value.slice(0, 5) + '00000' + value.slice(5, 6) + check;
  return value.slice(0, 6) + '0000' + marker + check;
}

function qrProduct(data: string) {
  // Bounded GS1 subset. Read AI 01 only. Never resolve a link, parse its
  // query as instructions or return the surrounding payload.
  const element = /^(?:\]Q301|\(01\))(\d{14})$/.exec(data);
  if (element) return element[1];
  const link = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\/01\/(\d{14})(.*)$/i.exec(data);
  if (!link) return null;
  const [path, query, extra] = link[2]!.split('?');
  if (extra !== undefined || !/^(?:\/10\/[a-z0-9._-]{1,20})?(?:\/21\/[a-z0-9._-]{1,20})?$/i.test(path!))
    return null;
  if (query !== undefined && !query.split('&').every((pair) => /^(?!01=)\d{2,4}=[a-z0-9._%-]+$/i.test(pair)))
    return null;
  return link[1];
}

function digits({ type, data }: ScanEvent) {
  if (typeof data !== 'string' || data.length > 512) return null;
  switch (type) {
    case 'upc_a':
      return /^\d{12}$/.test(data) ? data : null;
    case 'upc_e':
      return expandUpcE(data);
    case 'ean13':
      return /^\d{13}$/.test(data) ? data : null;
    case 'ean8':
      return /^\d{8}$/.test(data) ? data : null;
    case 'qr':
      return qrProduct(data);
    default:
      return null;
  }
}

export function readBarcode(event: ScanEvent, localNames?: ReadonlyMap<string, string>): ScanResult {
  const value = digits(event);
  if (!value || /^0+$/.test(value)) return { kind: 'unsupported' };
  const gtin = value.padStart(14, '0');
  // Weight the 14 positions 3,1,...,3,1 including the check digit.
  let sum = 0;
  for (let i = 0; i < gtin.length; i++) sum += Number(gtin[i]) * (i % 2 === 0 ? 3 : 1);
  if (sum % 10 !== 0) return { kind: 'unsupported' };
  const name = localNames?.get(gtin)?.trim();
  return { kind: 'product', gtin, name: name && name.length <= 80 ? name : null };
}

// One armed preview yields one review. Keep the closure across renders.
// Explicitly starting a new scan allows another batch of the same product.
export function createScanSession(localNames?: ReadonlyMap<string, string>) {
  let armed = true;
  return (event: ScanEvent): ScanResult | null => {
    if (!armed) return null;
    armed = false;
    return readBarcode(event, localNames);
  };
}
