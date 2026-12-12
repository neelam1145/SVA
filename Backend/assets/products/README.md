# Product Fulfillment PDFs — REQUIRED FOR LIVE LAUNCH

Place **4 real PDF files** here before going live. The app will serve these instead of generating stub study packs.

| Filename (exact) | Product | Price | Description |
|------------------|---------|-------|-------------|
| `printed-notes-physics.pdf` | Printed Notes - Physics | ₹299 | Bound physics volume for Classes 11-12 |
| `practice-papers-set.pdf` | Practice Papers Set | ₹199 | 10 solved + 10 unsolved board/entrance papers (PCM/PCB) |
| `soft-copy-bundle.pdf` | Soft Copy - Complete Bundle | ₹999 | Full digital pack: Physics, Chemistry, Math, Biology notes + PYQs |
| `formula-booklet.pdf` | Formula Booklet | ₹99 | Pocket PCM quick-revision formula reference |

## Requirements
- **Exact filenames** as above (lowercase, hyphens)
- **PDF format** (not scanned images, not other formats)
- **File size**: Recommended < 20 MB each for fast downloads
- **Content**: Final, proofread, production-ready materials

## How It Works
1. Customer purchases product via Razorpay
2. Payment verified → `Payment` record created with `productSlug` in metadata
3. Fulfillment endpoint (`/api/payments/fulfillment/:orderId?token=...`) checks this directory
4. If custom PDF exists → streams that file
5. If missing → falls back to generated stub study pack (shows "placeholder" content)

## Verification
Run deployment check to confirm all PDFs are present:
```bash
cd Backend
NODE_ENV=production BOOTSTRAP_ADMIN_PASS="YourPass12345678" npm run check:deployment
```
Expected: `PASS Custom store fulfillment PDFs present for all catalog items.`

## After Adding PDFs
```bash
git add Backend/assets/products/
git commit -m "Add production product fulfillment PDFs"
git push
# Render auto-deploys
```