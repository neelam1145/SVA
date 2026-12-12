import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { isPathInsideDir } from './pathSafety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PICKUP_LOCATION =
  'Science Vision Academy Desk, Back Gate of Holy Cross College, Gandhinagar, Ambikapur (7:00 AM - 9:00 PM)';

export const PRODUCT_CATALOG = {
  'printed-notes-physics': {
    name: 'Printed Notes - Physics',
    priceInr: 299,
    fulfillmentType: 'printed_pickup',
    pickupLocation: DEFAULT_PICKUP_LOCATION,
  },
  'practice-papers-set': {
    name: 'Practice Papers Set',
    priceInr: 199,
    fulfillmentType: 'printed_pickup',
    pickupLocation: DEFAULT_PICKUP_LOCATION,
  },
  'soft-copy-bundle': {
    name: 'Soft Copy - Complete Bundle',
    priceInr: 999,
    fulfillmentType: 'digital_pdf',
  },
  'formula-booklet': {
    name: 'Formula Booklet',
    priceInr: 99,
    fulfillmentType: 'printed_pickup',
    pickupLocation: DEFAULT_PICKUP_LOCATION,
  },
};

export function getCustomProductsDir() {
  const configured = String(process.env.PRODUCTS_DIR || '').trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(__dirname, '..', configured);
  }
  return path.resolve(__dirname, '../assets/products');
}

export function getCustomProductPdfPath(slug) {
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return null;
  const dir = getCustomProductsDir();
  const candidate = path.join(dir, `${slug}.pdf`);
  if (!isPathInsideDir(dir, candidate)) return null;
  return candidate;
}

const pdfValidation = new Map();

async function readValidPdf(pdfPath) {
  try {
    const bytes = await fs.readFile(pdfPath);
    if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-' ||
        !/%%EOF[\t\n\f\r ]*$/.test(bytes.subarray(-1024).toString('latin1'))) {
      return null;
    }
    const document = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    return document.getPageCount() > 0 ? bytes : null;
  } catch {
    return null;
  }
}

export async function readValidProductPdf(slug) {
  const pdfPath = getCustomProductPdfPath(slug);
  return pdfPath ? readValidPdf(pdfPath) : null;
}

export async function hasCustomProductPdf(slug) {
  const pdfPath = getCustomProductPdfPath(slug);
  if (!pdfPath) return false;
  try {
    const stat = await fs.stat(pdfPath, { bigint: true });
    if (!stat.isFile()) return false;

    const fingerprint = [pdfPath, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    const previous = pdfValidation.get(slug);
    if (previous?.fingerprint === fingerprint) return previous.result;

    const result = readValidPdf(pdfPath).then(Boolean);
    pdfValidation.set(slug, { fingerprint, result });
    return result;
  } catch {
    pdfValidation.delete(slug);
    return false;
  }
}

function getDisabledProductSlugs() {
  return new Set(
    String(process.env.UNAVAILABLE_PRODUCT_SLUGS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

/**
 * Evaluate whether a catalog SKU can currently be ordered and fulfilled.
 */
export async function getProductAvailability(slug) {
  const product = PRODUCT_CATALOG[slug];
  if (!product) {
    return {
      slug,
      exists: false,
      available: false,
      hasPdf: false,
      fulfillmentType: null,
      fulfillmentMode: 'unavailable',
      pickupDetails: null,
      reason: 'Product not found',
    };
  }

  const hasPdf = await hasCustomProductPdf(slug);
  const disabledSlugs = getDisabledProductSlugs();

  if (disabledSlugs.has(slug)) {
    return {
      slug,
      exists: true,
      available: false,
      disabledByEnv: true,
      hasPdf,
      fulfillmentType: product.fulfillmentType,
      fulfillmentMode: 'unavailable',
      pickupDetails: product.pickupLocation || null,
      reason:
        product.fulfillmentType === 'printed_pickup'
          ? 'Printed stock is temporarily out of stock for office pickup.'
          : 'This digital study material is temporarily unavailable.',
    };
  }

  if (product.fulfillmentType === 'digital_pdf') {
    return {
      slug,
      exists: true,
      available: hasPdf,
      disabledByEnv: false,
      hasPdf,
      fulfillmentType: product.fulfillmentType,
      fulfillmentMode: hasPdf ? 'digital_download' : 'unavailable',
      pickupDetails: null,
      reason: hasPdf ? null : 'Digital PDF bundle is pending upload and currently unavailable for purchase.',
    };
  }

  return {
    slug,
    exists: true,
    available: true,
    disabledByEnv: false,
    hasPdf,
    fulfillmentType: product.fulfillmentType,
    fulfillmentMode: hasPdf ? 'digital_and_pickup' : 'printed_pickup_slip',
    pickupDetails: product.pickupLocation || DEFAULT_PICKUP_LOCATION,
    reason: null,
  };
}

export function listStoreProducts() {
  return Promise.all(Object.entries(PRODUCT_CATALOG).map(async ([slug, product]) => {
    const status = await getProductAvailability(slug);
    return {
      slug,
      name: product.name,
      priceInr: product.priceInr,
      fulfillmentType: product.fulfillmentType,
      available: status.available,
      disabledByEnv: Boolean(status.disabledByEnv),
      hasPdf: status.hasPdf,
      fulfillmentMode: status.fulfillmentMode,
      pickupDetails: status.pickupDetails,
      reason: status.reason,
    };
  }));
}
