// Purchase (Odoo purchase.order / purchase.order.line), shaped by how 1CG actually uses it (since Oct 1):
// 70 POs, 6 vendors, made mostly by Shipping & Receiving when material arrives, confirmed and received the
// same day. Prices are always $0, so there are no price columns. Every line carries the Glazier Studio code,
// stick length, color / finish and system type, and the job.
export type PoState = 'draft' | 'sent' | 'purchase' | 'cancel';
export type SystemType = 'Curtain wall' | 'Storefront' | 'Other';
export interface PoLine { id: string; product: string; description: string; color: string; length: number; system: SystemType; qty: number; received: number; unit: string; /** The stocked item this line refills (Purchase > Items). */ item?: string }
export interface PurchaseOrder {
  id: string; ref: string; vendor: string; vendorRef: string; job: string; buyer: string; state: PoState;
  ordered: string; expected: string; arrived?: string; deliverTo: string; receiptId?: string; notes: string; mail?: { to: string; subject: string; body: string };
  lines: PoLine[]; log: { at: string; who: string; text: string }[];
}
export interface Vendor { id: string; name: string; contact: string; phone: string; email: string; leadDays: number; notes: string }

export const PO_STATES: Record<PoState, string> = { draft: 'RFQ', sent: 'RFQ sent', purchase: 'Purchase order', cancel: 'Cancelled' };
export const BUYERS = ['Shipping Receiving', 'Cameron Benfield', 'Cutting and Door Department', 'Anthony'];
export const UNITS = ['sticks', 'pcs', 'boxes', 'lites', 'rolls', 'tubes'];

export const vendorSeed: Vendor[] = [
  { id: 'v1', name: 'Oldcastle BuildingEnvelope', contact: 'Customer service', phone: '(866) 653-2278', email: 'orders@obe.example', leadDays: 21, notes: 'Curtain wall (Reliance, WW profiles) and cassette.' },
  { id: 'v2', name: 'Efco, LLC', contact: 'Inside sales', phone: '(800) 221-4169', email: 'orders@efco.example', leadDays: 28, notes: 'Curtain wall and storefront.' },
  { id: 'v3', name: 'Kawneer Company, Inc.', contact: 'Inside sales', phone: '(770) 449-5555', email: 'orders@kawneer.example', leadDays: 21, notes: 'Storefront (451T) and entrances.' },
  { id: 'v4', name: 'YKK Corporation Of America', contact: 'Customer service', phone: '(678) 838-6000', email: 'orders@ykk.example', leadDays: 21, notes: '' },
  { id: 'v5', name: 'TubeLite FL, LLC', contact: 'Customer service', phone: '(800) 866-2227', email: 'orders@tubelite.example', leadDays: 14, notes: '' },
  { id: 'v6', name: 'Trulite Glass & Aluminum Solutions, LLC', contact: 'Customer service', phone: '(800) 432-8132', email: 'orders@trulite.example', leadDays: 10, notes: '' },
];

let n = 0;
const l = (product: string, qty: number, received: number, color: string, system: SystemType = 'Curtain wall', description = product, length = 24, unit = 'sticks'): PoLine => ({ id: `pl${n++}`, product, description, color, length, system, qty, received, unit });
const po = (ref: string, vendor: string, job: string, buyer: string, state: PoState, ordered: string, lines: PoLine[], arrived?: string, receiptId?: string): PurchaseOrder => ({ id: ref.toLowerCase(), ref, vendor, vendorRef: '', job, buyer, state, ordered, expected: ordered, arrived, deliverTo: 'HQ/Pit Zone', receiptId, notes: '', lines, log: [{ at: new Date(ordered).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), who: buyer, text: state === 'draft' ? 'RFQ created.' : 'Purchase order confirmed.' }] });

// Modeled on the real P00224-P00239 (same vendors, buyers and line shape), on the portal's demo jobs.
export const poSeed: PurchaseOrder[] = [
  po('P00239', 'Oldcastle BuildingEnvelope', 'L01513', 'Shipping Receiving', 'purchase', '2026-11-14T14:29', [l('WW-536', 3, 3, 'Sunstorm Pewter'), l('WW-537', 3, 3, 'Sunstorm Pewter')], '2026-11-14T14:36'),
  po('P00238', 'Efco, LLC', 'L01583', 'Shipping Receiving', 'purchase', '2026-11-14T10:57', [l('E-5504', 12, 12, 'Class I Clear Anodized'), l('E-5506', 8, 8, 'Class I Clear Anodized')], '2026-11-14T10:58'),
  po('P00237', 'Oldcastle BuildingEnvelope', 'L01610', 'Shipping Receiving', 'purchase', '2026-11-14T10:40', [l('WW-548', 5, 5, 'Champagne Anodized')], '2026-11-14T10:41'),
  po('P00233', 'Efco, LLC', 'L01583', 'Cameron Benfield', 'purchase', '2026-10-28T09:05', [l('E-5504', 40, 40, 'Class I Clear Anodized'), l('E-5506', 36, 36, 'Class I Clear Anodized'), l('E-5510', 22, 22, 'Class I Clear Anodized'), l('E-5512', 18, 18, 'Class I Clear Anodized'), l('E-PB1', 30, 30, 'Class I Clear Anodized', 'Curtain wall', 'Pressure bar'), l('E-FC1', 30, 30, 'Class I Clear Anodized', 'Curtain wall', 'Face cap')], '2026-10-28T09:11'),
  po('P00232', 'Kawneer Company, Inc.', 'S01645', 'Cameron Benfield', 'purchase', '2026-10-21T09:50', [l('451T-001', 28, 0, 'Black Anodized', 'Storefront', 'Head'), l('451T-005', 36, 0, 'Black Anodized', 'Storefront', 'Jamb'), l('451T-012', 24, 0, 'Black Anodized', 'Storefront', 'Sill'), l('451T-020', 16, 0, 'Black Anodized', 'Storefront', 'Mullion')]),
  po('P00231', 'Efco, LLC', 'L01583', 'Shipping Receiving', 'draft', '2026-10-20T16:01', [l('E-5504', 6, 0, 'Class I Clear Anodized')]),
  po('P00230', 'Efco, LLC', 'L01598', 'Shipping Receiving', 'purchase', '2026-10-20T14:20', [l('E-5504', 20, 20, 'Class I Clear Anodized'), l('E-5506', 20, 20, 'Class I Clear Anodized'), l('E-5510', 12, 8, 'Class I Clear Anodized')], '2026-10-20T15:48'),
  po('P00229', 'Oldcastle BuildingEnvelope', '', 'Cutting and Door Department', 'draft', '2026-10-16T16:35', [l('RCS208', 10, 0, 'Class I Clear Anodized', 'Curtain wall', 'Cassette clip'), l('RCS207', 10, 0, 'Class I Clear Anodized', 'Curtain wall', 'Cassette clip')]),
  po('P00226', 'Efco, LLC', 'L01598', 'Shipping Receiving', 'purchase', '2026-10-14T09:21', [l('E-5512', 6, 6, 'Class I Clear Anodized'), l('E-PB1', 10, 10, 'Class I Clear Anodized', 'Curtain wall', 'Pressure bar'), l('E-FC1', 10, 10, 'Class I Clear Anodized', 'Curtain wall', 'Face cap')], '2026-10-14T09:23'),
  po('P00225', 'Oldcastle BuildingEnvelope', 'S01547', 'Shipping Receiving', 'purchase', '2026-10-12T17:21', [l('WW-122', 14, 14, 'Kynar Bone White')], '2026-10-12T17:25'),
  po('P00224', 'YKK Corporation Of America', 'S01376', 'Shipping Receiving', 'purchase', '2026-10-10T10:57', [l('YES-45TU-01', 18, 18, 'Black Anodized', 'Storefront', 'Head / sill')], '2026-10-10T10:58'),
];

/** Receipt status the way Odoo shows it. */
export function receiptStatus(p: PurchaseOrder): 'Nothing to receive' | 'Waiting' | 'Partly received' | 'Fully received' {
  if (p.state !== 'purchase') return 'Nothing to receive';
  const q = p.lines.reduce((a, x) => a + x.qty, 0), r = p.lines.reduce((a, x) => a + Math.min(x.received, x.qty), 0);
  return r === 0 ? 'Waiting' : r < q ? 'Partly received' : 'Fully received';
}
