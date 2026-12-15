import PDFDocument from 'pdfkit';
import { readValidProductPdf, PRODUCT_CATALOG } from './productCatalog.js';

const PRODUCT_PACKS = {
  'printed-notes-physics': {
    subtitle: 'Class 11 & 12 Physics — Chapter-Wise Study Notes & Solved Numericals',
    sections: [
      {
        heading: 'Unit 1: Electrostatics & Capacitance',
        items: [
          'Coulomb Law in vector form: F_12 = (1 / 4*pi*eps0) * (q1*q2 / r^2) r_hat_12.',
          'Gauss Theorem: Flux Phi = q_enclosed / eps0. Electric field inside a hollow spherical shell = 0; outside E = kQ / r^2.',
          'Parallel-Plate Capacitor with dielectric slab of thickness t: C = eps0*A / (d - t + t/K).',
          'Solved Example: Two charges +4 uC and -2 uC are 30 cm apart. Zero potential lies 20 cm from +4 uC between them and 30 cm beyond -2 uC.',
        ],
      },
      {
        heading: 'Unit 2: Current Electricity & Magnetism',
        items: [
          'Drift velocity v_d = -(e*E*tau)/m; Current I = n*e*A*v_d; Vector Ohm Law J = sigma*E.',
          'Kirchhoff Rules: Junction Rule (charge conservation) & Loop Rule (energy conservation).',
          'Biot-Savart Law: dB = (mu0 / 4*pi) * (I dl sin(theta) / r^2). Center of circular loop: B = mu0*I / (2R).',
          'Printed Copy Pickup: Present this Receipt/Order ID at the Gandhinagar, Ambikapur desk (7:00 AM - 9:00 PM) to collect your bound physics volume.',
        ],
      },
    ],
  },
  'practice-papers-set': {
    subtitle: '10 Solved + 10 Unsolved Board & Entrance Practice Papers (PCM / PCB)',
    sections: [
      {
        heading: 'Solved Sample Paper Highlights (Set A)',
        items: [
          'Q1 (Physics): Derive lens maker formula (1/f) = (n21 - 1)(1/R1 - 1/R2) for thin convex lens.',
          'Q2 (Chemistry): Explain why haloalkanes undergo nucleophilic substitution easily while haloarenes resist SN1/SN2 due to resonance.',
          'Q3 (Mathematics): Evaluate Integral from 0 to pi/2 of sin(x) / (sin(x) + cos(x)) dx. Solution: Using f(a-x) property, 2I = pi/2 => I = pi/4.',
          'Q4 (Biology): Distinguish between spermatogenesis and oogenesis with ploidy stages.',
        ],
      },
      {
        heading: 'Timed Mock Practice Set (Unsolved Drill)',
        items: [
          'Drill 1: A wire of resistance 16 ohm is melted and drawn to half its original radius. Find the new resistance (Ans: 256 ohm).',
          'Drill 2: Calculate the EMF at 298 K for Zn(s) | Zn2+(0.1M) || Cu2+(0.01M) | Cu(s) given E0_cell = 1.10 V.',
          'Drill 3: Solve dy/dx + y*tan(x) = sec(x) with y(0) = 0.',
          'Physical Booklet Collection: Show this Order ID at Science Vision Academy office to collect the full 20-paper printed booklet + OMR sheets.',
        ],
      },
    ],
  },
  'soft-copy-bundle': {
    subtitle: 'Complete Digital Bundle — Physics, Chemistry, Mathematics & Biology Notes + PYQs',
    sections: [
      {
        heading: '1. Physics Master Summary',
        items: [
          'Mechanics & Gravitation: v^2 = u^2 + 2as; Escape velocity v_e = sqrt(2GM/R) = 11.2 km/s.',
          'Electrostatics & Optics: Lens formula 1/f = 1/v - 1/u; Fringe width beta = lambda*D / d; de Broglie lambda = h / mv.',
        ],
      },
      {
        heading: '2. Chemistry Master Summary',
        items: [
          'Physical Chemistry: PV = nRT; Raoult Law P = x_A*P0_A + x_B*P0_B; Nernst E = E0 - (0.0591/n) log Q.',
          'Organic Chemistry: SN1 (carbocation, racemic) vs SN2 (backside attack, inversion); Aldol & Cannizzaro reactions.',
        ],
      },
      {
        heading: '3. Mathematics & Biology High-Yield Pack',
        items: [
          'Calculus & Vectors: d/dx(tan^-1 x) = 1/(1+x^2); Integration by parts; Scalar triple product [a b c].',
          'Genetics & Physiology: Central dogma DNA -> RNA -> Protein; Lac Operon regulation; Hardy-Weinberg p^2 + 2pq + q^2 = 1.',
        ],
      },
    ],
  },
  'formula-booklet': {
    subtitle: 'PCM Quick Revision Formula Booklet — Pocket Exam Reference',
    sections: [
      {
        heading: 'Physics Rapid Formulas',
        items: [
          'Kinematics & Work: K = p^2 / (2m); Angular momentum L = I*omega; Simple pendulum T = 2*pi*sqrt(l/g).',
          'Electricity & AC: R = rho*L/A; Impedance Z = sqrt(R^2 + (XL - XC)^2); Resonance f0 = 1 / (2*pi*sqrt(LC)).',
        ],
      },
      {
        heading: 'Chemistry & Mathematics Rapid Formulas',
        items: [
          'Thermo & Kinetics: dG = dH - T*dS; First-order t_1/2 = 0.693 / k; Arrhenius k = A * exp(-Ea / RT).',
          'Algebra & Trig: Quadratic roots [-b +/- sqrt(b^2 - 4ac)] / 2a; sin(2x) = 2sin(x)cos(x); Baye Theorem P(A|B).',
        ],
      },
    ],
  },
};

function resolveProductSlug(payment) {
  try {
    const meta = JSON.parse(payment.metadata_json || '{}');
    if (meta.productSlug && /^[a-z0-9-]+$/i.test(meta.productSlug)) {
      return meta.productSlug;
    }
  } catch {
    // ignore malformed metadata
  }
  return null;
}

/**
 * Stream an approved custom product PDF from Backend/assets/products/<slug>.pdf if present,
 * reject unavailable digital SKUs cleanly, or generate an office pickup slip + topic pack for printed items.
 */
export async function streamProductFulfillmentPdf(res, payment) {
  const slug = resolveProductSlug(payment);
  const safeOrderId = String(payment.razorpay_order_id).replace(/[^a-zA-Z0-9_-]/g, '_');

  const pdf = await readValidProductPdf(slug);
  if (pdf) {
    return res.attachment(`SVA_${slug}_${safeOrderId}.pdf`).send(pdf);
  }

  const productMeta = slug ? PRODUCT_CATALOG[slug] : null;
  if (productMeta?.fulfillmentType === 'digital_pdf') {
    return res.status(409).json({
      error: 'Digital PDF file is unavailable. Please contact the academy with your order ID.',
    });
  }

  const template = (slug && PRODUCT_PACKS[slug]) || null;
  const subtitle = template?.subtitle || `Study Pack & Order Fulfillment: ${payment.item_name}`;
  const baseSections = template
    ? template.sections.map((s) => ({ heading: s.heading, items: [...s.items] }))
    : [
        {
          heading: 'Order & Collection Details',
          items: [
            `Purchased Item: ${payment.item_name}`,
            `For printed materials, present this slip at ${productMeta?.pickupLocation || 'Science Vision Academy Desk, Gandhinagar, Ambikapur (7:00 AM - 9:00 PM)'}.`,
          ],
        },
      ];

  const sections =
    productMeta?.fulfillmentType === 'printed_pickup'
      ? [
          {
            heading: 'Printed Copy Pickup Details',
            items: [
              `Order ID: ${payment.razorpay_order_id} | Buyer: ${payment.buyer_name || 'Student'}`,
              `Office Pickup & Stock Note: Present Order ID ${payment.razorpay_order_id} at ${productMeta.pickupLocation} to collect your printed copy.`,
            ],
          },
          ...baseSections,
        ]
      : baseSections;

  const pack = { subtitle, sections };

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="SVA_${safeOrderId}_Study_Pack.pdf"`);

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(res);

  doc.rect(0, 0, 595, 100).fill('#0a2463');
  doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text('SCIENCE VISION ACADEMY', 50, 26);
  doc.fillColor('#ff6b35').fontSize(11).font('Helvetica').text(pack.subtitle, 50, 56, { width: 495 });

  doc
    .fillColor('#0a2463')
    .fontSize(13)
    .font('Helvetica-Bold')
    .text(`Issued to: ${payment.buyer_name || 'Student'}   |   Order: ${payment.razorpay_order_id}`, 50, 122);
  doc.moveTo(50, 144).lineTo(545, 144).strokeColor('#ff6b35').lineWidth(2).stroke();

  let y = 166;
  for (const section of pack.sections) {
    if (y > 700) {
      doc.addPage();
      y = 50;
    }
    doc.fillColor('#0a2463').fontSize(12).font('Helvetica-Bold').text(section.heading, 50, y, { width: 495 });
    y += 22;
    doc.fillColor('#1a202c').fontSize(10.5).font('Helvetica');
    for (const item of section.items) {
      if (y > 735) {
        doc.addPage();
        y = 50;
      }
      doc.text(`• ${item}`, 58, y, { width: 485 });
      y += doc.heightOfString(`• ${item}`, { width: 485 }) + 8;
    }
    y += 8;
  }

  doc
    .fillColor('#718096')
    .fontSize(9)
    .text(
      'Science Vision Academy • Back Gate of Holy Cross College, Gandhinagar, Ambikapur • Phone: 9669608490 | 9399248499 • Email: support@sciencevisionacademy.com',
      50,
      775,
      { align: 'center', width: 495 }
    );
  doc.end();
  return undefined;
}
